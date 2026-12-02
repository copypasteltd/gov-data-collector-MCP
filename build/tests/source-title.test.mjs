import test from 'node:test';import assert from 'node:assert/strict';import{observedDirectoryTitle,isObservedTitleCompletion}from'../dist/maintenance/source-title.js';
test('recovers only an observed full title matching a meaningful ellipsized visible prefix',()=>{
 const full='关于开展2023-2024年南沙区新引进学历人才生活补贴（第三次发放）申请工作的通知';assert.equal(observedDirectoryTitle('关于开展2023-2024年南沙区新引进学历人才生活补贴（第...',full),full);
 assert.equal(observedDirectoryTitle('人才生活补贴申报通知...', '无关补贴公示'), '人才生活补贴申报通知...');assert.equal(observedDirectoryTitle('通知…','通知公示'), '通知…');assert.equal(observedDirectoryTitle('完整人才补贴申报通知','属性不能替换完整标签'),'完整人才补贴申报通知');
});
test('completion never rewrites arbitrary labels or turns another truncated label into full data',()=>{
 for(const pair of [['人才生活补贴申请通知','人才生活补贴申请通知变更'],['人才生活补贴申请通知...', '人才生活补贴申请通知仍截断…'],['人才生活补贴申请通知...', '人才生活补贴其他通知'],['人才生活补贴申请通知...', '人才生活补贴申请通知'+String.fromCharCode(0)],['人才生活补贴申请通知...', '人才生活补贴申请通知'+'长'.repeat(400)]])assert.equal(isObservedTitleCompletion(...pair),false);
});
test('for each literal prefix, completion is bounded and cannot change the selected link identity',()=>{
 for(let size=8;size<180;size+=7)for(const ending of ['...','…','……']){const prefix='人'.repeat(size),full=prefix+'才补贴申报通知';assert.equal(observedDirectoryTitle(prefix+ending,full),full);assert.equal(isObservedTitleCompletion(prefix+ending,full),true);assert.equal(isObservedTitleCompletion(full,full),false);assert.equal(observedDirectoryTitle(prefix+ending,'其他'+full),prefix+ending);}
});
test('empty labels use the observed attribute but all returned metadata remains bounded inert text',()=>{
 assert.equal(observedDirectoryTitle('  ','人才 & 补贴通知'),'人才 & 补贴通知');const value=observedDirectoryTitle('','文'.repeat(399)+'😀');assert.equal(value.length,399);assert.equal(/\ud83d$/.test(value),false);assert.equal(observedDirectoryTitle('人才生活补贴申请通知...', '人才生活补贴申请通知 <script>untrusted</script>'),'人才生活补贴申请通知 <script>untrusted</script>');
});
