// Migration 5 additions only. Existing publication JSON/evidence stays immutable.
export const PUBLIC_SERVICE_RELIABILITY_SQL = String.raw`
  ALTER TABLE publications ADD COLUMN public_scope TEXT CHECK (public_scope IS NULL OR length(public_scope)<=20000);
  ALTER TABLE publications ADD COLUMN as_of TEXT CHECK (as_of IS NULL OR length(as_of)<=80);

  CREATE FUNCTION policy_window_boundary(value TEXT) RETURNS JSONB
  LANGUAGE plpgsql IMMUTABLE AS $$
  DECLARE parts TEXT[]; y INT; m INT; d INT; hh INT; mm INT; ss INT; oh INT; om INT; fraction_ms INT; sign INT; instant TIMESTAMPTZ;
  BEGIN
    IF value IS NULL OR length(value)<10 OR length(value)>29 THEN RETURN NULL; END IF;
    IF value ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
      y=substring(value,1,4)::INT;m=substring(value,6,2)::INT;d=substring(value,9,2)::INT;
      IF y<1 OR y>9999 THEN RETURN NULL; END IF;
      instant=make_date(y,m,d)::timestamp AT TIME ZONE INTERVAL '+08:00';
      RETURN jsonb_build_object('kind','day','epoch_ms',extract(epoch FROM instant)*1000);
    END IF;
    parts=regexp_match(value,'^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})(?:[.]([0-9]{1,3}))?(Z|([+-])([0-9]{2}):([0-9]{2}))$');
    IF parts IS NULL OR parts[8]='-00:00' THEN RETURN NULL; END IF;
    y=parts[1]::INT;m=parts[2]::INT;d=parts[3]::INT;hh=parts[4]::INT;mm=parts[5]::INT;ss=parts[6]::INT;
    oh=coalesce(parts[10],'0')::INT;om=coalesce(parts[11],'0')::INT;
    IF y<1 OR y>9999 OR hh>23 OR mm>59 OR ss>59 OR oh>23 OR om>59 THEN RETURN NULL; END IF;
    fraction_ms=rpad(coalesce(parts[7],''),3,'0')::INT;
    sign=CASE WHEN parts[9]='-' THEN -1 ELSE 1 END;
    instant=(make_date(y,m,d)::timestamp + make_interval(hours=>hh,mins=>mm,secs=>ss+fraction_ms/1000.0) - make_interval(mins=>sign*(oh*60+om))) AT TIME ZONE 'UTC';
    RETURN jsonb_build_object('kind','timestamp','epoch_ms',extract(epoch FROM instant)*1000);
  EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format OR invalid_text_representation OR numeric_value_out_of_range THEN RETURN NULL;
  END $$;

  CREATE FUNCTION policy_window_assessment(w JSONB, checked_at TIMESTAMPTZ) RETURNS JSONB
  LANGUAGE plpgsql IMMUTABLE AS $$
  DECLARE recorded TEXT; status TEXT; basis TEXT='recorded_only'; s JSONB; e JSONB; a NUMERIC; ending NUMERIC;
  BEGIN
    w=coalesce(w,'{}'::jsonb);recorded=coalesce(w->>'status','unknown');status=recorded;
    IF recorded IN ('open','upcoming') THEN
      status='unknown';basis='insufficient_precision';s=policy_window_boundary(w->>'start');e=policy_window_boundary(w->>'end');
      a=extract(epoch FROM checked_at)*1000;
      ending=(e->>'epoch_ms')::numeric + CASE WHEN e->>'kind'='day' THEN 86399999 ELSE 0 END;
      IF w->'start'='null'::jsonb AND e IS NOT NULL AND a>ending THEN status='closed';basis='calendar_only';
      ELSIF s IS NOT NULL AND e IS NOT NULL AND s->>'kind'=e->>'kind' AND (s->>'epoch_ms')::numeric<=(e->>'epoch_ms')::numeric THEN
        status=CASE WHEN a<(s->>'epoch_ms')::numeric THEN 'upcoming' WHEN a>ending THEN 'closed' ELSE 'open' END;basis='calendar_only';
      END IF;
    END IF;
    RETURN w || jsonb_build_object('status',status,'recorded_status',recorded,'assessed_at',to_char(checked_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'assessment_basis',basis,'timezone','Asia/Shanghai','notice','仅按已记录的申报窗口日期作日历推算，不代表实时核验或当前实际受理；申报窗口关闭不等于政策失效，政策适用性及实际核验时间须另行核实。');
  END $$;
`;
