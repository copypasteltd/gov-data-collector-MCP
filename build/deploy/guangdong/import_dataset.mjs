import { readFile, stat } from 'node:fs/promises';
import { loadConfig } from '../../dist/config.js';
import { Repository } from '../../dist/storage/repository.js';
import { GeographyRepository } from '../../dist/storage/geography.js';
const files = process.argv.slice(2);
if (!files.length || files.length > 4) throw new Error('Provide one to four explicit topology dataset JSON paths. Last imported snapshot becomes active.');
const config = await loadConfig(), repository = new Repository(config.database), geography = new GeographyRepository(repository);
try {
  await repository.initialize();
  await repository.acquireRuntimeLock(() => { throw new Error('Topology import execution ownership lost'); });
  for (const file of files) {
    const info = await stat(file); if (!info.isFile() || info.size > 32 * 1024 * 1024) throw new Error('Dataset is not a bounded JSON file');
    const dataset = JSON.parse(await readFile(file, 'utf8'));
    console.log(JSON.stringify(await geography.importDataset(dataset)));
  }
  const summary = await geography.summary();
  console.log(JSON.stringify({ dataset: summary.dataset?.dataset_id, counts: summary.counts, expected: summary.expected, coverage: summary.coverage }));
} finally { await repository.close(); }
