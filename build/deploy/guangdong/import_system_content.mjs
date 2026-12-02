import {readFile,stat} from 'node:fs/promises';
import {loadConfig} from '../../dist/config.js';
import {Repository} from '../../dist/storage/repository.js';
import {GeographyContentRepository} from '../../dist/storage/geography-content.js';
const file=process.argv[2];if(!file)throw new Error('Provide explicit system content JSON path.');
if((await stat(file)).size>2*1024*1024)throw new Error('System content exceeds import limit.');
const config=await loadConfig(),repo=new Repository(config.database);
try{await repo.initialize();await repo.acquireRuntimeLock(()=>{throw new Error('Import lock lost');});console.log(JSON.stringify(await new GeographyContentRepository(repo).importContent(JSON.parse(await readFile(file,'utf8')))));}finally{await repo.close();}
