"""Deterministic automatic layout and local XML-subset previews. Not draw.io renderer."""
import heapq,json,math,os
from pathlib import Path
import xml.etree.ElementTree as ET
from PIL import Image,ImageDraw,ImageFont

def positions_for(view,nodes):
    if view['id']=='erd':
        bands=[[["table:research"],["table:events","table:replies","table:publications"]],[["table:geo_datasets"],["table:geo_areas","table:geo_system_content"],["table:geo_sources","table:geo_policy_links"]],[["table:schema_migrations"]]]
        result={};top=180
        for band in bands:
            hs=[sum(nodes[id]['height'] for id in col)+80*(len(col)-1) for col in band];bh=max(hs);x=70
            for i,col in enumerate(band):
                y=top+(bh-hs[i])/2
                for id in col:
                    n=nodes[id];result[id]=(x,round(y/10)*10,n['width'],n['height']);y+=n['height']+80
                x+=max(nodes[id]['width'] for id in col)+220
            top+=bh+140
        return result
    layers=view['layers'];heights=[len(col)*150+(len(col)-1)*100 for col in layers];height=max(heights);result={}
    for i,col in enumerate(layers):
        y=180+(height-heights[i])/2
        for id in col:result[id]=(70+i*460,round(y/10)*10,310,150);y+=250
    return result

def hit(a,b,r,pad=8):
    x,y,w,h=r;x-=pad;y-=pad;w+=2*pad;h+=2*pad
    if a[0]==b[0]:return x<a[0]<x+w and max(min(a[1],b[1]),y)<min(max(a[1],b[1]),y+h)
    if a[1]==b[1]:return y<a[1]<y+h and max(min(a[0],b[0]),x)<min(max(a[0],b[0]),x+w)
    return False

def port_sides(a,b):
    x,y,w,h=a;tx,ty,tw,th=b
    if tx>=x+w:return 'right','left'
    if x>=tx+tw:return 'left','right'
    return ('bottom','top') if ty>=y+h else ('top','bottom')
def make_ports(es,positions):
    groups={};ports={}
    for e in es:
        a,b=port_sides(positions[e['source']],positions[e['target']])
        if e['source']==e['target']:a,b='right','right'
        for key,side in [('source',a),('target',b)]:groups.setdefault((e[key],side),[]).append((e['id'],key))
    for (id,side),members in groups.items():
        x,y,w,h=positions[id]
        for i,m in enumerate(members):
            f=(i+1)/(len(members)+1)
            if side=='right':p=(x+w,y+h*f);q=(p[0]+35,p[1])
            elif side=='left':p=(x,y+h*f);q=(p[0]-35,p[1])
            elif side=='top':p=(x+w*f,y);q=(p[0],p[1]-35)
            else:p=(x+w*f,y+h);q=(p[0],p[1]+35)
            ports[m]=(p,q)
    return ports

def route(e,positions,ports,used):
    start,sa=ports[(e['id'],'source')];end,ta=ports[(e['id'],'target')]
    if e['source']==e['target']:
        x=max(start[0],end[0])+65;return [start,(x,start[1]),(x,end[1]),end]
    xs={start[0],end[0],sa[0],ta[0],20};ys={start[1],end[1],sa[1],ta[1],150}
    for x,y,w,h in positions.values():xs.update([x-35,x+w+35]);ys.update([y-35,y+h+35])
    xs=sorted(xs);ys=sorted(ys);ix={v:i for i,v in enumerate(xs)};iy={v:i for i,v in enumerate(ys)}
    begin=(ix[sa[0]],iy[sa[1]],-1);goal=(ix[ta[0]],iy[ta[1]])
    heap=[(0,0,begin)];dist={begin:0};prev={};finish=None
    while heap:
        _,cost,state=heapq.heappop(heap)
        if cost!=dist.get(state):continue
        i,j,d=state;a=(xs[i],ys[j])
        if (i,j)==goal:finish=state;break
        for ni,nj,nd in [(i-1,j,0),(i+1,j,0),(i,j-1,1),(i,j+1,1)]:
            if not(0<=ni<len(xs) and 0<=nj<len(ys)):continue
            b=(xs[ni],ys[nj])
            if any(hit(a,b,r) for r in positions.values()):continue
            penalty=0
            for ua,ub in used:
                if a[0]==b[0]==ua[0]==ub[0] and max(min(a[1],b[1]),min(ua[1],ub[1]))<min(max(a[1],b[1]),max(ua[1],ub[1])):penalty+=600
                if a[1]==b[1]==ua[1]==ub[1] and max(min(a[0],b[0]),min(ua[0],ub[0]))<min(max(a[0],b[0]),max(ua[0],ub[0])):penalty+=600
                if a[0]==b[0] and ua[1]==ub[1] and min(ua[0],ub[0])<a[0]<max(ua[0],ub[0]) and min(a[1],b[1])<ua[1]<max(a[1],b[1]):penalty+=120
                if a[1]==b[1] and ua[0]==ub[0] and min(a[0],b[0])<ua[0]<max(a[0],b[0]) and min(ua[1],ub[1])<a[1]<max(ua[1],ub[1]):penalty+=120
            nc=cost+abs(a[0]-b[0])+abs(a[1]-b[1])+(45 if d not in [-1,nd] else 0)+penalty;ns=(ni,nj,nd)
            if nc<dist.get(ns,float('inf')):dist[ns]=nc;prev[ns]=state;heapq.heappush(heap,(nc+abs(b[0]-ta[0])+abs(b[1]-ta[1]),nc,ns))
    if finish is None:raise RuntimeError('No obstacle-free route '+e['id'])
    pts=[];cur=finish
    while cur!=begin:pts.append((xs[cur[0]],ys[cur[1]]));cur=prev[cur]
    pts.append(sa);pts.reverse();pts=[start,*pts,end];clean=[]
    for p in pts:
        if clean and p==clean[-1]:continue
        if len(clean)>1 and (clean[-2][0]==clean[-1][0]==p[0] or clean[-2][1]==clean[-1][1]==p[1]):clean[-1]=p
        else:clean.append(p)
    used.extend(zip(clean,clean[1:]));return clean

def font(size):
    windows=Path(os.environ.get('SystemRoot','/Windows'))
    for p in [windows/'Fonts/msyh.ttc',windows/'Fonts/simhei.ttf']:
        if p.exists():return ImageFont.truetype(str(p),max(9,round(size)))
    return ImageFont.load_default()
def wrap(text,width,f,draw):
    lines=[]
    for line in text.split('\n'):
        cur=''
        for c in line:
            if cur and draw.textlength(cur+c,font=f)>width:lines.append(cur);cur=c
            else:cur+=c
        lines.append(cur)
    return lines

def set_style(cell,**updates):
    s=dict(p.split('=',1) for p in cell.get('style','').split(';') if '=' in p);s.update({k:str(v) for k,v in updates.items()});cell.set('style',';'.join(k+'='+v for k,v in s.items())+';')
def text_cell(root,id,label,x,y,w,h,size=14):
    cell=ET.SubElement(root,'mxCell',{'id':id,'value':label,'vertex':'1','parent':'1','style':f'text;html=1;whiteSpace=wrap;align=left;verticalAlign=top;fontSize={size};fontFamily=Microsoft YaHei;fontColor=#172033;strokeColor=none;fillColor=none;'})
    ET.SubElement(cell,'mxGeometry',{'x':str(x),'y':str(y),'width':str(w),'height':str(h),'as':'geometry'})

def preview(out,view,nodes,colors,positions,routes,relations,labels):
    width=int(max(x+w for x,y,w,h in positions.values())+90);diagram_bottom=int(max(y+h for x,y,w,h in positions.values()))
    legend_lines=['Legend: blue=module | orange=HTTP/MCP | purple=auth/config | green=database | yellow=artifact | gray=external']
    ledger=[f'R{i+1}  '+e['source'].replace('table:','')+' → '+e['target'].replace('table:','')+' | '+e['label'] for i,e in enumerate(relations)]
    cols=2 if width<2000 else 3;rows=math.ceil(len(ledger)/cols);height=diagram_bottom+155+rows*46
    scale=min(1,2200/width);im=Image.new('RGB',(round(width*scale),round(height*scale)),'white');draw=ImageDraw.Draw(im)
    svg=ET.Element('svg',{'xmlns':'http://www.w3.org/2000/svg','viewBox':f'0 0 {width} {height}','width':str(width),'height':str(height),'role':'img','aria-label':view['name']})
    ET.SubElement(svg,'title').text=view['name'];ET.SubElement(svg,'desc').text='Local source-backed XML-subset preview; NOT native draw.io export. Individual objects are in the editable .drawio.'
    ET.SubElement(svg,'rect',{'width':str(width),'height':str(height),'fill':'white'})
    def txt(x,y,s,size=14,color='#172033',bold=False):
        a={'x':str(x),'y':str(y+size),'font-family':'Microsoft YaHei, sans-serif','font-size':str(size),'fill':color}
        if bold:a['font-weight']='bold'
        ET.SubElement(svg,'text',a).text=s;draw.text((x*scale,y*scale),s,font=font(size*scale),fill=color)
    txt(60,20,view['name'],25,bold=True);txt(60,60,'SOURCE-BACKED / 源码追溯 · XML-subset preview / 非原生 draw.io 导出',14,'#4b5563')
    for i,line in enumerate(wrap(view['note'],(width-120)*scale,font(13*scale),draw)):txt(60,88+i*19,line,13)
    defs=ET.SubElement(svg,'defs');mk=ET.SubElement(defs,'marker',{'id':'arrow','markerWidth':'8','markerHeight':'8','refX':'7','refY':'4','orient':'auto','markerUnits':'strokeWidth'});ET.SubElement(mk,'path',{'d':'M0,0 L8,4 L0,8 Z','fill':'#4b5563'})
    for eid,pts in routes.items():
        ET.SubElement(svg,'path',{'d':'M '+' L '.join(f'{x:g},{y:g}' for x,y in pts),'fill':'none','stroke':'#4b5563','stroke-width':'1.5','marker-end':'url(#arrow)','data-model-id':eid})
        draw.line([(x*scale,y*scale) for x,y in pts],fill='#4b5563',width=max(1,round(1.5*scale)))
        a,b=pts[-2:];theta=math.atan2(b[1]-a[1],b[0]-a[0]);tri=[b,(b[0]-9*math.cos(theta-.45),b[1]-9*math.sin(theta-.45)),(b[0]-9*math.cos(theta+.45),b[1]-9*math.sin(theta+.45))];draw.polygon([(x*scale,y*scale) for x,y in tri],fill='#4b5563')
    for id,(x,y,w,h) in positions.items():
        n=nodes[id];fill,stroke=colors[n['kind']]
        ET.SubElement(svg,'rect',{'x':str(x),'y':str(y),'width':str(w),'height':str(h),'rx':'0' if view['id']=='erd' else '12','fill':fill,'stroke':stroke,'stroke-width':'1.5','data-model-id':id})
        draw.rounded_rectangle((x*scale,y*scale,(x+w)*scale,(y+h)*scale),radius=0 if view['id']=='erd' else round(12*scale),fill=fill,outline=stroke,width=max(1,round(1.5*scale)))
        label=n['label'] if view['id']=='erd' else (id[6:]+'\n快照内物理表' if id.startswith('table:') else n['label'])
        sz=14 if view['id']=='erd' else 15;step=21 if view['id']=='erd' else 23
        lines=wrap(label,(w-28)*scale,font(sz*scale),draw)
        if len(lines)*step+28>h:raise RuntimeError('Text overflow '+id)
        for j,line in enumerate(lines):txt(x+14,y+10+j*step,line,sz,bold=j==0)
        p=n['provenance'];ref=p['path'].replace('build/src/','src/').replace('build/','')+':'+str(p['line'])
        if view['id']!='erd':txt(x+14,y+h-22,ref,10,'#4b5563')
        if view['id']=='execution':txt(x+14,y+h-42,'Boundary: '+n['properties']['trust_boundary'],10,'#4b5563')
    for i,(eid,point) in enumerate(labels.items()):
        x,y=point;label=f'R{i+1}'
        ET.SubElement(svg,'rect',{'x':str(x-3),'y':str(y-2),'width':'38','height':'19','fill':'white'});draw.rectangle(((x-3)*scale,(y-2)*scale,(x+35)*scale,(y+17)*scale),fill='white');txt(x,y,label,12)
    txt(60,diagram_bottom+50,legend_lines[0],13,'#4b5563')
    colw=(width-120)/cols
    for i,line in enumerate(ledger):
        col=i//rows;row=i%rows;x=60+col*colw;y=diagram_bottom+90+row*46
        for j,s in enumerate(wrap(line,(colw-22)*scale,font(12*scale),draw)[:2]):txt(x,y+j*17,s,12)
    ET.indent(svg);ET.ElementTree(svg).write(str(out)+'.svg',encoding='utf-8',xml_declaration=True);im.save(str(out)+'.png')
    return {'width':im.width,'height':im.height,'renderer':'local XML-subset preview','native_drawio_export':False},(width,height),ledger

def refine(dest,views,nodes,edges,colors,out):
    tree=ET.parse(dest);report=[];geometry={}
    # Width-aware ERD heights: all physical column labels are shown without truncation.
    scratch=ImageDraw.Draw(Image.new('RGB',(1,1)))
    for id,n in nodes.items():
        if id.startswith('table:'):n['height']=math.ceil((36+len(wrap(n['label'],n['width']-28,font(14),scratch))*21)/10)*10
    for page,view in zip(tree.getroot().findall('diagram'),views):
        root=page.find('mxGraphModel/root');model=page.find('mxGraphModel');positions=positions_for(view,nodes);selected=set(view['nodes'])
        es=[e for e in edges if e['source'] in selected and e['target'] in selected and (not view.get('include_kinds') or e['kind'] in view['include_kinds']) and e['kind'] not in view.get('exclude_kinds',[])]
        emap={e['id']:e for e in es};cellmap={}
        for holder in list(root):
            cell=holder if holder.tag=='mxCell' else holder.find('mxCell')
            if cell is None:continue
            mid=holder.get('data-model-id') or cell.get('data-model-id')
            if not mid:continue
            if cell.get('edge')=='1':
                if mid not in emap:root.remove(holder)
                else:cellmap[mid]=cell
            elif mid in positions:
                x,y,w,h=positions[mid];n=nodes[mid];label=n['label'] if view['id']=='erd' else (mid[6:]+'\n快照内物理表' if mid.startswith('table:') else n['label'])
                if cell is holder:cell.set('value',label)
                else:holder.set('label',label)
                cell.set('style',n['style'] if view['id']=='erd' else n['style'].replace('align=left;verticalAlign=top;',''))
                cell.find('mxGeometry').attrib.update({'x':str(x),'y':str(y),'width':str(w),'height':str(h)})
        ports=make_ports(es,positions);routes={};labels={};used=[]
        for i,e in enumerate(es):
            cell=cellmap[e['id']];pts=route(e,positions,ports,used);routes[e['id']]=pts;s=positions[e['source']];t=positions[e['target']];a=pts[0];b=pts[-1]
            set_style(cell,exitX=(a[0]-s[0])/s[2],exitY=(a[1]-s[1])/s[3],entryX=(b[0]-t[0])/t[2],entryY=(b[1]-t[1])/t[3],exitPerimeter=0,entryPerimeter=0)
            cell.set('value',f'R{i+1}');cell.set('data-provenance',json.dumps(e['provenance'],ensure_ascii=False,separators=(',',':')))
            g=cell.find('mxGeometry');g.clear();g.set('relative','1');g.set('as','geometry');ar=ET.SubElement(g,'Array',{'as':'points'})
            for x,y in pts[1:-1]:ET.SubElement(ar,'mxPoint',{'x':f'{x:g}','y':f'{y:g}'})
            a,b=pts[0],pts[1];dx=b[0]-a[0];dy=b[1]-a[1];length=abs(dx)+abs(dy);fraction=min(0.5,48/max(1,length))
            lx=a[0]+dx*fraction;ly=a[1]+dy*fraction;labels[e['id']]=(lx+4,ly-17)
            # Match native editable edge-label geometry to the preview label anchor.
            g.set('x','-1');g.set('y','0');ET.SubElement(g,'mxPoint',{'x':str(lx+15-a[0]),'y':str(ly-7-a[1]),'as':'offset'})
        preview_info,(width,height),ledger=preview(out/view['id'],view,nodes,colors,positions,routes,es,labels)
        text_cell(root,view['id']+'--title',view['name']+'\n'+view['note'],60,20,width-120,110,18)
        bottom=max(y+h for x,y,w,h in positions.values());text_cell(root,view['id']+'--legend','Legend: blue=module / orange=HTTP-MCP / purple=auth-config / green=database / yellow=artifact / gray=external',60,bottom+45,width-120,40,13)
        cols=2 if width<2000 else 3;rows=math.ceil(len(ledger)/cols);colw=(width-120)/cols
        for i,line in enumerate(ledger):text_cell(root,view['id']+f'--relation-{i}',line,60+(i//rows)*colw,bottom+90+(i%rows)*46,colw-22,42,12)
        model.attrib.update({'pageWidth':str(width),'pageHeight':str(height),'page':'0','background':'#ffffff'})
        geometry[view['id']]={'positions':positions,'routes':routes,'relations':[{**e,'reference':f'R{i+1}'} for i,e in enumerate(es)]}
        report.append({'id':view['id'],'name':view['name'],'nodes':len(positions),'edges':len(es),'layout':'automatic semantic layers + Manhattan A* obstacle routing','preview':preview_info})
    ET.indent(tree);tree.write(dest,encoding='utf-8',xml_declaration=True)
    return geometry,report
