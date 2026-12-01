import type { AreaQuery } from './geography-types.js';
import { AppError } from './errors.js';
import { id, integer, string } from './validation.js';
import { GeographyRepository } from '../storage/geography.js';
export class AreaService {
  constructor(private readonly geography: GeographyRepository) {}
  summary(dataset?: string) { return this.geography.summary(dataset ? id(dataset, 'dataset_id') : undefined); }
  list(input: Record<string, unknown>) {
    const q: AreaQuery = { limit: integer(input.limit,'limit',100,1,200), offset: integer(input.offset,'offset',0,0,100000), query: string(input.query,'query',200), administrative_only: input.administrative_only !== false };
    if (input.dataset_id) q.dataset_id = id(input.dataset_id,'dataset_id');
    if (input.parent_id) q.parent_id = id(input.parent_id,'parent_id');
    if (input.area_id) q.area_id = id(input.area_id,'area_id');
    if (input.level !== undefined) q.level = integer(input.level,'level',1,1,4);
    return this.geography.list(q);
  }
  detail(areaId: string, dataset?: string) { return this.geography.detail(id(areaId,'area_id'), dataset ? id(dataset,'dataset_id') : undefined); }
}
