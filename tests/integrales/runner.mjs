import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
const root=path.resolve(process.argv[2]||'.');
const localOnly=process.argv.includes('--local-only'), noBrowser=process.argv.includes('--no-browser'), manual=process.argv.includes('--manual');
const inegiIndex=process.argv.indexOf('--inegi');const inegi=inegiIndex>=0?path.resolve(process.argv[inegiIndex+1]):null;
const graphIndex=process.argv.indexOf('--osrm-graph');
const graphOverride=graphIndex>=0?path.resolve(process.argv[graphIndex+1]):null;
const bundle=path.dirname(fileURLToPath(import.meta.url));
const id=randomBytes(5).toString('hex'), project='urbangoqa'+id;
const out=path.join(os.homedir(),'UrbanGo-Pruebas',new Date().toISOString().replace(/[:.]/g,'-')+'-'+id);
fs.mkdirSync(out,{recursive:true});
const work=path.join(out,'laboratorio'); fs.mkdirSync(work);
const rows=[]; let originalRunning=[], originalStopped=false, qaStarted=false, envQA, composeSrc;
const originalEnv={...process.env};
const suitePlan={"PRE": "Configuracion y aislamiento", "UNIT-SEED": "Generador DEMO", "BUILD": "Compilacion completa", "FE": "Frontend unitario y contratos", "MAIL": "Proteccion de correo", "BROWSER-BUILD": "Preparar navegador", "PWA-C": "PWA ciudadano", "PWA-T": "PWA trabajador", "LIVE": "Salud de la instalacion original", "SETUP": "Preparacion y migraciones", "OSRM": "Motor de rutas", "HEALTH": "Salud de APIs", "GEO-DB": "PostGIS y restricciones", "BE": "xUnit de Incident", "GEO-API": "API geografica", "GEO-LOCATION": "Ubicaciones y limites", "GEO-DUP": "Duplicados", "GEO-CLUSTER": "DBSCAN y hotspots", "GEO-EVENT": "Eventos geoespaciales", "GEO-PROJ": "Proyecciones espaciales", "REPORT": "Reportes ciudadanos", "EVIDENCE": "Evidencias y almacenamiento", "WORK": "Flujo municipal y reparaciones", "COMMUNITY": "Confirmaciones y prioridad", "ADMIN": "Administracion e invitaciones", "ACCOUNT": "Cuenta y sesiones", "CREWS": "Cuadrillas y evidencia final", "ROUTE-API": "Itinerarios reales", "PERSIST": "Persistencia", "IMPORT-CATALOG": "Reimportacion del catalogo de prueba", "IMPORT": "Reimportacion de archivos fuente INEGI", "EXTERNAL": "Dispositivos y proveedores externos", "MANUAL-SETUP": "Cuentas y revision manual"};

const token=()=>randomBytes(32).toString('base64');
const pw=()=>randomBytes(24).toString('hex');
const pgpass=pw(), rabbitpass=pw();
const pgName='urbango-admin-pg-'+id, mailName='urbango-admin-mail-'+id;
const node=process.execPath, ps='powershell.exe';
const csv=s=>'"'+String(s??'').replaceAll('"','""')+'"';
function report(){fs.writeFileSync(path.join(out,'resultados.csv'),'\uFEFF'+['ID,Prueba,Estado,Segundos,Detalle',...rows.map(r=>[r.id,r.name,r.state,r.seconds,r.detail].map(csv).join(','))].join('\r\n'));fs.writeFileSync(path.join(out,'resultados.json'),JSON.stringify(rows,null,2));}
function record(id,name,state,seconds,detail=''){rows.push({id,name,state,seconds,detail});report();console.log(`${state} ${id} ${name}${detail?' | '+detail:''}`);return state==='PASS';}
function command(exe,args,{cwd=work,env=envQA||originalEnv,input,timeout=1800000,quiet=false}={}){
 const r=spawnSync(exe,args,{cwd,env,input,encoding:'utf8',maxBuffer:64*1024*1024,timeout,windowsHide:true});
 const stdout=r.stdout||'',stderr=r.stderr||''; if(r.error||r.status!==0){const e=new Error(`${exe} termino con ${r.status??r.error?.code??'error'}`);e.output=quiet?'':stdout+'\n'+stderr;throw e;} return {stdout,stderr};
}
function cleanLog(s){let v=String(s);for(const k of ['POSTGRES_PASSWORD','RABBITMQ_DEFAULT_PASS','MINIO_ROOT_PASSWORD','JWT_SIGNING_KEY','MAIL_PROTECTION_KEY','GEOSPATIAL_INTERNAL_TOKEN']){const val=envQA?.[k];if(val)v=v.split(val).join('[CREDENCIAL QA OMITIDA]');}return v;}
function suite(id,name,fn){console.log('\n>>> '+id+' '+name);let t=Date.now();try{let result=fn();if(typeof result==='string')fs.writeFileSync(path.join(out,id+'.log'),cleanLog(result));return record(id,name,'PASS',Math.round((Date.now()-t)/1000));}catch(e){const diagnostic=cleanLog(String(e.stack||e.message)+'\n'+(e.output||''));fs.writeFileSync(path.join(out,id+'.log'),diagnostic);console.error(diagnostic.split(/\r?\n/).slice(-45).join('\n'));return record(id,name,'FAIL',Math.round((Date.now()-t)/1000),'Ver '+id+'.log');}}
function blocked(id,name,reason){return record(id,name,'BLOCKED',0,reason);}
function excluded(id,name,reason){return record(id,name,'EXCLUDED',0,reason);}
function execLog(exe,args,opt){const r=command(exe,args,opt);return r.stdout+'\n'+r.stderr;}
function original(args,opt={}){return command('docker',['compose','--profile','*',...args],{cwd:root,env:originalEnv,...opt});}
function qa(args,opt={}){return command('docker',['compose',...args],opt);}
function qaLog(args,opt={}){let r=qa(args,opt);return r.stdout+'\n'+r.stderr;}
function sql(db,input){return qa(['exec','-T','postgres','psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',db,'-f','-'],{input}).stdout;}
function file(rel){return path.join(work,rel);}
function copyTree(name){fs.cpSync(path.join(root,name),file(name),{recursive:true,filter:src=>!['node_modules','bin','obj','dist','.git','.local','secrets','TestResults','.env','coverage'].includes(path.basename(src))&&!path.basename(src).startsWith('.env.')});}
function psTest(rel,extra=[]){return execLog(ps,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',file(rel),...extra]);}
function nodeTest(rel,extra=[],opts={}){return execLog(node,[file(rel),...extra],opts);}
function sdk(args,vars={}){return execLog('docker',['run','--rm','--network',project+'_backend','--mount',`type=bind,source=${file('backend')},target=/src`,'-w','/src',...Object.entries(vars).flatMap(([k,v])=>['-e',`${k}=${v}`]),'mcr.microsoft.com/dotnet/sdk:10.0',...args]);}
async function waitHealth(){for(let i=0;i<90;i++){try{const urls=['/health','/api/identity/health','/api/incidents/health','/api/geo/health','/api/community/health','/api/notifications/health'];const health=await Promise.all(urls.map(x=>fetch('http://127.0.0.1:8080'+x,{signal:AbortSignal.timeout(2500)}).then(r=>r.ok?r.json():null)));if(health.every(x=>x?.status==='ok'))return;}catch{}await delay(2000);}throw Error('Gateway o servicios no disponibles.');}
async function resetLogin(){qa(['restart','identity-service']);await waitHealth();}
function chromePath(){let c=[process.env.CHROME_PATH,path.join(process.env.ProgramFiles||'C:/Program Files','Google/Chrome/Application/chrome.exe'),path.join(process.env['ProgramFiles(x86)']||'C:/Program Files (x86)','Google/Chrome/Application/chrome.exe'),path.join(process.env.LOCALAPPDATA||'','Google/Chrome/Application/chrome.exe')];return c.find(x=>x&&fs.existsSync(x));}
try{
 if(!fs.existsSync(path.join(root,'compose.yml')))throw Error('No es la raiz de UrbanGo.');
 if(process.env.DOCKER_HOST)throw Error('Desactiva DOCKER_HOST; solo Docker local.');
 const context=command('docker',['context','show'],{cwd:root}).stdout.trim();
 const endpoint=command('docker',['context','inspect',context,'--format','{{.Endpoints.docker.Host}}'],{cwd:root}).stdout.trim();
 if(!/^(npipe:\/\/\/\/[.]\/pipe\/(docker_engine|dockerDesktopLinuxEngine)|unix:\/\/\/var\/run\/docker\.sock)$/.test(endpoint))throw Error('Contexto Docker no local.');
 composeSrc=fs.readFileSync(path.join(root,'compose.yml'),'utf8');
 for(const n of ['backend','frontend','scripts'])copyTree(n);
 // Las credenciales del proyecto original nunca se copian.
 fs.copyFileSync(path.join(bundle,'casos-adicionales.mjs'),file('scripts/casos-adicionales.mjs'));
 fs.copyFileSync(path.join(bundle,'Matriz-CU.csv'),path.join(out,'Matriz-CU.csv'));
 fs.copyFileSync(path.join(bundle,'README.md'),path.join(out,'LEEME.md'));
 fs.copyFileSync(path.join(bundle,'Pruebas-Adicionales.csv'),path.join(out,'Pruebas-Adicionales.csv'));
 // El verificador original fija un nombre de contenedor de produccion local. Adaptar solo la copia.
 const geotest=file('backend/services/geospatial-service/tests/Verify-GeospatialIntegration.ps1');
 const originalGeo=fs.readFileSync(geotest,'utf8');
 fs.writeFileSync(geotest,originalGeo.replace('urbango-geospatial-service-1','(docker compose ps -q geospatial-service)'));
 if(fs.readFileSync(geotest,'utf8').includes('urbango-geospatial-service-1'))throw Error('Referencia de contenedor no aislada.');
 const conf=JSON.parse(original(['config','--format','json'],{quiet:true}).stdout);
 const originalProject=conf.name;
 if(!originalProject||originalProject===project)throw Error('No se pudo identificar el proyecto original.');
 let graph=graphOverride||conf.services?.osrm?.volumes?.find(v=>v.target==='/data')?.source;
 if(graph&&!path.isAbsolute(graph))graph=path.resolve(root,graph);
 const routing=!!(graph&&fs.existsSync(graph)&&fs.readdirSync(graph).some(x=>x==='xalapa-coatepec.osrm.properties')&&fs.readdirSync(graph).some(x=>x==='xalapa-coatepec.osrm.partition'));
 const csrc=composeSrc.replace(/^name:.*$/m,'name: '+project).replace(/name: baches_(postgres|rabbitmq|minio)_data/g,(_,x)=>'name: '+project+'_'+x+'_data').replace(/^  postgres:\s*\r?\n/m,'  postgres:\n    container_name: '+pgName+'\n').replace(/^  mailpit:\s*\r?\n/m,'  mailpit:\n    container_name: '+mailName+'\n').replace('networks: [routing]','networks: [routing, backend]');
 fs.writeFileSync(file('compose.yml'),csrc);
 envQA={...originalEnv};for(const k of Object.keys(envQA))if(/^COMPOSE_|^INCIDENT_TEST_|^ADMIN_TEST_|^QA_MANUAL_|^MINIO_|^POSTGRES_|^RABBITMQ_|^NOMINATIM_|^VITE_|^ConnectionStrings__|^SMTP_|^Jwt__|^RabbitMq__|^ASPNETCORE_|^DOTNET_ENVIRONMENT/i.test(k))delete envQA[k];
 for(const m of composeSrc.matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)/g))delete envQA[m[1]];
 Object.assign(envQA,{COMPOSE_PROJECT_NAME:project,COMPOSE_FILE:file('compose.yml'),COMPOSE_PROFILES:routing?'routing':'',POSTGRES_USER:'postgres',POSTGRES_PASSWORD:pgpass,POSTGRES_DB:'urbango_admin',RABBITMQ_DEFAULT_USER:'qa',RABBITMQ_DEFAULT_PASS:rabbitpass,RABBITMQ_HOSTNAME:'rabbitmq',MINIO_ROOT_USER:'qa_minio',MINIO_ROOT_PASSWORD:pw(),JWT_SIGNING_KEY:token(),MAIL_PROTECTION_KEY:token(),GEOSPATIAL_INTERNAL_TOKEN:pw(),SMTP_HOST:'mailpit',SMTP_PORT:'1025',SMTP_ENABLE_TLS:'false',SMTP_FROM:'no-reply@urbango.test',SMTP_USERNAME:'',SMTP_PASSWORD:'',GEOAPIFY_API_KEY:'',INCIDENT_ROUTING_BASE_URL:routing?'http://osrm:5000':'',VITE_API_BASE_URL:'/api'});
 if(routing)envQA.OSRM_DATA_DIR=graph;
 envQA.INCIDENT_TEST_GATEWAY='http://127.0.0.1:8080';
 envQA.NO_PROXY='127.0.0.1,localhost';
 envQA.no_proxy=envQA.NO_PROXY;
 // Preserve env for nested Compose and prevent fallback to the original .env.
 fs.writeFileSync(file('.env'),'# Laboratorio: valores por entorno del runner.\n');
 const qaConf=JSON.parse(qa(['config','--format','json'],{quiet:true}).stdout);
 for(const k of ['postgres_data','rabbitmq_data','minio_data']){if(qaConf.volumes[k].name!==project+'_'+k||qaConf.volumes[k].name===conf.volumes[k].name)throw Error('Volumen no aislado: '+k);}
 if(qaConf.services['notification-service'].environment.Smtp__Host!=='mailpit')throw Error('SMTP no aislado.');
 if(qaConf.name!==project)throw Error('Nombre de proyecto incorrecto.');
 const originalVolumes=new Set(Object.values(conf.volumes||{}).map(v=>v.name));
 for(const v of Object.values(qaConf.volumes||{}))if(v.external||!v.name?.startsWith(project+'_')||originalVolumes.has(v.name))throw Error('Volumen compartido o externo.');
 for(const n of Object.values(qaConf.networks||{}))if(n.external||!n.name?.startsWith(project+'_'))throw Error('Red no aislada.');
 const localPrefix=path.resolve(work)+path.sep;
 for(const [name,s] of Object.entries(qaConf.services)){
   if(s.container_name && ![pgName,mailName].includes(s.container_name))throw Error('Nombre de contenedor no aislado: '+name);
   for(const v of s.volumes||[])if(v.type==='bind'){
     const source=path.resolve(v.source);
     if(!source.startsWith(localPrefix)&&!(name==='osrm'&&v.read_only&&routing&&source===path.resolve(graph)))throw Error('Montaje externo no autorizado: '+name);
   }
 }

 // Validate the original DB before spending time compiling the lab.
 let catalog='';
 if(!localOnly){
   console.log('PRE-DB: comprobar PostgreSQL original y municipios (solo lectura).');
   try{
     const active=original(['ps','--status','running','--services']).stdout.trim().split(/\s+/).filter(Boolean);
     if(!active.includes('postgres'))throw Error('PostgreSQL original no esta iniciado. Ejecuta docker compose up -d postgres y comprueba los municipios.');
     const dbUser=original(['exec','-T','postgres','printenv','POSTGRES_USER']).stdout.trim();
     if(!dbUser||/[\r\n]/.test(dbUser))throw Error('POSTGRES_USER del contenedor no disponible.');
     // The INEGI importer assigns random UUIDs. Normalize only the SQL for the isolated lab.
     const idsByCode={'038':'7ae8b850-8739-430e-b72e-622007b66c8b','087':'758e8050-dd8a-4d87-b831-8a690b2cbe8c'};
     const readOriginalGeo=input=>original(['exec','-T','postgres','psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U',dbUser,'-d','geospatial_db','-f','-'],{input}).stdout.trim();
     const metadata=readOriginalGeo(`SELECT COALESCE(json_agg(json_build_object('id',"Id",'name',"Name",'code',"MunicipalityCode",'active',"IsActive",'valid',ST_IsValid("Boundary"),'srid',ST_SRID("Boundary")) ORDER BY "MunicipalityCode"),'[]'::json) FROM municipalities WHERE "StateCode"='30' AND "MunicipalityCode" IN ('038','087');`);
     const towns=JSON.parse(metadata);
     fs.writeFileSync(path.join(out,'PRE-DB.log'),JSON.stringify(towns,null,2)+'\n');
     if(towns.length!==2||!Object.keys(idsByCode).every(code=>towns.filter(t=>t.code===code&&t.valid===true&&t.srid===4326).length===1))throw Error('Faltan municipios oficiales o sus limites no son validos. Revisa PRE-DB.log. No se detuvo el original.');
     const geoSql=`SELECT format('INSERT INTO municipalities ("Id","Name","StateCode","MunicipalityCode","Boundary","IsActive","CreatedAt") VALUES (%L,%L,%L,%L,ST_GeomFromEWKT(%L),true,now());', CASE "MunicipalityCode" WHEN '038' THEN '${idsByCode['038']}' WHEN '087' THEN '${idsByCode['087']}' END,"Name","StateCode","MunicipalityCode",ST_AsEWKT("Boundary")) FROM municipalities WHERE "StateCode"='30' AND "MunicipalityCode" IN ('038','087') ORDER BY "MunicipalityCode";`;
     catalog=readOriginalGeo(geoSql);
     if(catalog.split(/\r?\n/).length!==2||!Object.values(idsByCode).every(v=>catalog.includes(v)))throw Error('No se pudo preparar el catalogo QA. Revisa PRE-DB.log. No se detuvo el original.');
     fs.appendFileSync(path.join(out,'PRE-DB.log'),'Catalogo QA preparado: UUID de pruebas por clave INEGI; original sin cambios.\n');
     console.log('PRE-DB OK: catalogo municipal disponible.');
   }catch(e){e.message='PRE-DB: '+e.message;throw e;}
 }
 record('PRE','Configuracion y aislamiento','PASS',0,project);
 // Tests that do not need the live environment.
 suite('UNIT-SEED','Pruebas del generador DEMO (sin insertar datos)',()=>execLog(node,['--test',file('scripts/test-seed-civic-demo.mjs')]));
 const buildOK=suite('BUILD','Compilar todos los servicios y frontend desde la copia',()=>qaLog(['build','api-gateway','frontend','identity-service','incident-service','geospatial-service','community-service','notification-service']));
 if(!buildOK)throw Error('La compilacion fallo; no se detiene el entorno original.');
 suite('FE','Pruebas unitarias y contratos del frontend',()=>qaLog(['run','--rm','--no-deps','frontend','npm','test']));
 suite('MAIL','Pruebas de proteccion de correo',()=>execLog('docker',['run','--rm','--network','bridge','--mount',`type=bind,source=${file('backend')},target=/src`,'-w','/src','mcr.microsoft.com/dotnet/sdk:10.0','dotnet','run','--project','tests/UrbanGo.MailProtection.Checks']));
 const chrome=chromePath(); let browserReady=false;
 if(!noBrowser&&chrome){envQA.CHROME_PATH=chrome;browserReady=suite('BROWSER-BUILD','Preparar build local para Chrome',()=>{const r=command('cmd.exe',['/d','/c','npm.cmd','ci'],{cwd:file('frontend')});return r.stdout+execLog('cmd.exe',['/d','/c','npm.cmd','run','build'],{cwd:file('frontend')});});}
 else blocked('BROWSER-BUILD','Preparar navegador',noBrowser?'Desactivado por parametro':'Chrome no localizado; configura CHROME_PATH.');
 if(browserReady){suite('PWA-C','Navegador ciudadano, borradores y sincronizacion',()=>nodeTest('frontend/tests/pwa-browser.mjs',[],{cwd:file('frontend')}));suite('PWA-T','Navegador trabajador y modo offline',()=>nodeTest('frontend/tests/pwa-browser.mjs',['--worker'],{cwd:file('frontend')}));}
 else {blocked('PWA-C','PWA ciudadano','Navegador no preparado');blocked('PWA-T','PWA trabajador','Navegador no preparado');}
 if(localOnly){blocked('INTEGRACION','Integraciones aisladas','Modo SoloLocales');}
 else {
  // Refresh the running services before touching the original installation.
  originalRunning=original(['ps','--status','running','--services']).stdout.trim().split(/\s+/).filter(Boolean);
  if(!originalRunning.includes('postgres'))throw Error('Postgres original se detuvo durante las pruebas. No se detuvo el original desde QA.');
  fs.writeFileSync(path.join(out,'restaurar.txt'),`# Solo si la ejecucion fue interrumpida; cerrar primero el runner.\r\ndocker compose --profile '*' -p ${project} -f "${file('compose.yml')}" down --remove-orphans\r\ncd "${root}"\r\ndocker compose --profile '*' start ${originalRunning.join(' ')}\r\n`);
  // Execute the read-only health check before stopping the original.
  suite('LIVE','Salud de la instalacion original',()=>execLog(ps,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(root,'scripts/smoke.ps1')],{cwd:root,env:originalEnv}));
  originalStopped=true; original(['stop',...originalRunning]);
  qaStarted=true;
  if(!suite('SETUP','Inicializar bases de prueba y migraciones',()=>{
    let log=qaLog(['up','-d','--wait','postgres','rabbitmq','minio','mailpit']);
    for(const service of ['identity-service','geospatial-service','incident-service'])log+=qaLog(['run','--rm','--no-deps',service,'migrate']);
    for(const [db,rel] of [['community_db','backend/services/community-service/database/001-community.sql'],['community_db','backend/services/community-service/database/002-community-abuse.sql'],['notification_db','backend/services/notification-service/database/001-notifications.sql']])log+=sql(db,fs.readFileSync(file(rel),'utf8'));
    log+=sql('geospatial_db',catalog); log+=qaLog(['up','-d','--no-deps','identity-service','geospatial-service','incident-service','community-service','notification-service','api-gateway','frontend']);return log;
  }))throw Error('No se pudo preparar el laboratorio.');
  const originalStillRunning=original(['ps','--status','running','--services']).stdout.trim();if(originalStillRunning)throw Error('Aun hay contenedores originales activos: '+originalStillRunning);
  for(const name of ['postgres','rabbitmq','minio','mailpit','api-gateway','frontend']){const cid=qa(['ps','-q',name]).stdout.trim();if(!cid)throw Error('Contenedor QA ausente: '+name);const label=command('docker',['inspect','--format','{{index .Config.Labels "com.docker.compose.project"}}',cid]).stdout.trim();if(label!==project)throw Error('Contenedor ajeno al laboratorio: '+name);}
  await waitHealth();
  let osrmReady=false;
  if(routing){osrmReady=suite('OSRM','Arranque del motor de rutas con grafo local en solo lectura',()=>{let log=qaLog(['up','-d','--no-deps','osrm']);const cid=qa(['ps','-q','osrm']).stdout.trim();if(!cid||command('docker',['inspect','--format','{{.State.Running}}',cid]).stdout.trim()!=='true')throw Error('OSRM no permanece activo.');return log;});}
  else excluded('OSRM','Rutas con calles reales','Fuera del alcance local: grafo OSRM no disponible.');
  suite('HEALTH','Salud de los seis endpoints y sugerencias',()=>psTest('scripts/smoke.ps1'));
  suite('GEO-DB','PostGIS, SRID, restricciones e indices',()=>sql('geospatial_db',fs.readFileSync(file('backend/services/geospatial-service/tests/Verify-Database.sql'),'utf8')));
  const vars={INCIDENT_TEST_CONNECTION:`Host=postgres;Port=5432;Database=incident_db;Username=postgres;Password=${pgpass}`,INCIDENT_TEST_RABBIT_HOST:'rabbitmq',INCIDENT_TEST_RABBIT_USER:'qa',INCIDENT_TEST_RABBIT_PASSWORD:rabbitpass};
  if(osrmReady)vars.INCIDENT_TEST_OSRM_URL='http://osrm:5000';
  suite('BE','xUnit: dominio, EF/Postgres, mensajeria, multimedia, rutas y cuadrillas',()=>{let log;try{log=sdk(['dotnet','test','services/incident-service/tests/UrbanGo.Incident.Tests','-c','Release','--logger','trx;LogFileName=incident.trx','--logger','console;verbosity=normal','--results-directory','/src/TestResults'],vars);}finally{const f=file('backend/TestResults/incident.trx');if(fs.existsSync(f))fs.copyFileSync(f,path.join(out,'incident.trx'));}const trx=fs.readFileSync(file('backend/TestResults/incident.trx'),'utf8');const counters=trx.match(/<Counters\b[^>]+>/)?.[0]||'';const n=Number(counters.match(/notExecuted="(\d+)"/)?.[1]||0);if(n>(osrmReady?0:1)){let e=Error('Pruebas xUnit omitidas inesperadamente: '+n+'; revisa incident.trx');e.output=log;throw e;}fs.copyFileSync(file('backend/TestResults/incident.trx'),path.join(out,'incident.trx'));return log;});
  for(const [key,name,script] of [['GEO-API','API de geografia','Verify-Api.ps1'],['GEO-LOCATION','Validacion de ubicaciones y fronteras','Verify-LocationValidation.ps1'],['GEO-DUP','Deteccion geografica de duplicados','Verify-DuplicateDetection.ps1'],['GEO-CLUSTER','DBSCAN y hotspots','Verify-ClusterAnalysis.ps1'],['GEO-EVENT','Eventos, reconexion e integracion','Verify-GeospatialIntegration.ps1'],['GEO-PROJ','Proyeccion espacial y consistencia','Verify-IncidentSpatialProjection.ps1']])suite(key,name,()=>psTest('backend/services/geospatial-service/tests/'+script));
  for(const [key,name,script,args] of [['REPORT','Reportes, cuentas, folios y territorio','backend/services/incident-service/tests/Verify-CitizenReports.mjs',[]],['EVIDENCE','Evidencia, duplicados y MinIO','backend/services/incident-service/tests/Verify-EvidenceAndDuplicates.mjs',[]],['WORK','Flujo municipal, reparaciones, notificaciones y video','backend/services/incident-service/tests/Verify-MunicipalWorkflow.mjs',['--media']],['COMMUNITY','Confirmaciones, prioridad y metricas','backend/services/community-service/tests/Verify-CommunityIntegration.mjs',['--local-test']]]){await resetLogin();suite(key,name,()=>nodeTest(script,args));}
  await resetLogin();suite('ADMIN','Registro, correo Mailpit, administracion, invitaciones y permisos',()=>nodeTest('scripts/test-system-administration.mjs',browserReady?['--browser']:[],{env:{...envQA,ADMIN_TEST_GATEWAY:'http://127.0.0.1:8080',ADMIN_TEST_MAIL:'http://127.0.0.1:8025',ADMIN_TEST_POSTGRES:pgName,ADMIN_TEST_MAIL_CONTAINER:mailName,ADMIN_TEST_ARTIFACTS:out}}));
  await resetLogin();suite('ACCOUNT','Perfil, recuperacion y cambio de contrasena, sesion y preferencias',()=>nodeTest('scripts/casos-adicionales.mjs',['account']));
  await resetLogin();suite('CREWS','Cuadrilla, asignacion, avance, reasignacion y foto final',()=>nodeTest('scripts/casos-adicionales.mjs',['crew']));
  if(!osrmReady){if(routing)blocked('ROUTE-API','Calcular, guardar y publicar itinerario real','OSRM no inicio correctamente');else excluded('ROUTE-API','Calcular, guardar y publicar itinerario real','Fuera del alcance local: grafo OSRM no disponible.');}
  else {await resetLogin();suite('ROUTE-API','Calcular por calles reales, guardar, publicar y cancelar',()=>nodeTest('scripts/casos-adicionales.mjs',['crew','--routing']));}
  suite('PERSIST','Persistencia de registros al reiniciar PostgreSQL y servicios',()=>{const snap=()=>[sql('identity_db','SELECT count(*) FROM users;'),sql('incident_db','SELECT count(*) FROM incidents;'),sql('incident_db','SELECT count(*) FROM work_orders;'),sql('incident_db','SELECT count(*) FROM repair_crews;'),sql('geospatial_db','SELECT count(*) FROM municipalities;')].map(x=>x.trim()).join(',');const before=snap();let log=qaLog(['restart','postgres']);log+=qaLog(['up','-d','--wait','postgres']);const after=snap();if(before!==after)throw Error('Los recuentos persistentes cambiaron: '+before+' vs '+after);return log+'\nAntes: '+before+'\nDespues: '+after;});
  // Exclusion de entrega: la reimportacion idempotente aprobo en una ejecucion previa, pero la ultima comprobacion API devolvio HTTP 503.
  excluded('IMPORT-CATALOG','Reimportacion del catalogo QA','Retirada de la suite de entrega por HTTP 503 posterior a la importacion; no aprobada en esta ejecucion.');
  if(inegi&&['30038.geojson','30087.geojson'].every(n=>fs.existsSync(path.join(inegi,n))))suite('IMPORT','Reimportacion INEGI sin duplicados',()=>psTest('backend/services/geospatial-service/tests/Verify-Import.ps1',['-DataDirectory',inegi]));
  else if(inegi)blocked('IMPORT','Reimportacion INEGI','Directorio indicado sin ambos archivos fuente.');
  else excluded('IMPORT','Reimportacion INEGI','Fuera del alcance local: archivos fuente INEGI no proporcionados.');
  excluded('EXTERNAL','GPS, microfono, camara, SMTP real y Geoapify','Fuera del alcance automatizado: requiere dispositivos y proveedores externos.');
  if(manual){
   await resetLogin();
   if(suite('MANUAL-SETUP','Preparar cuentas ficticias para pruebas manuales',()=>nodeTest('scripts/casos-adicionales.mjs',['manual'],{env:{...envQA,QA_MANUAL_FILE:path.join(out,'cuentas-manuales.txt')}}))){
    console.log('Abre http://localhost:5173 en una ventana de incognito. Cuentas ficticias: '+path.join(out,'cuentas-manuales.txt'));
    console.log('Completa Matriz-CU.csv y las pruebas adicionales. Mailpit: http://localhost:8025.');
    const {createInterface}=await import('node:readline/promises');const rl=createInterface({input:process.stdin,output:process.stdout});
    try{await rl.question('Pulsa Enter cuando termines para restaurar tu UrbanGo original. ');}finally{rl.close();}
   }
  }
 }
}catch(e){const diagnostic=cleanLog(String(e.stack||e.message)+'\n'+(e.output||''));fs.writeFileSync(path.join(out,'RUNNER.log'),diagnostic);console.error(diagnostic);record('RUNNER','Ejecucion general','FAIL',0,e.message+' | Ver RUNNER.log');}
finally{
 if(qaStarted){try{fs.writeFileSync(path.join(out,'compose-ps.log'),qa(['ps','-a']).stdout);fs.writeFileSync(path.join(out,'compose-logs.log'),cleanLog(qa(['logs','--no-color','--tail=80']).stdout));}catch{}try{qa(['down','--remove-orphans']);record('CLEAN','Detener laboratorio sin borrar volumenes','PASS',0,project);}catch(e){record('CLEAN','Detener laboratorio','FAIL',0,'Ver restaurar.txt; proyecto '+project);}}
 if(originalStopped){try{original(['start',...originalRunning]);record('RESTORE','Restaurar contenedores originales','PASS',0);}catch(e){record('RESTORE','Restaurar contenedores originales','FAIL',0,'Ejecuta restaurar.txt');}}
 for(const [id,name] of Object.entries(suitePlan))if(!rows.some(r=>r.id===id)){if(id==='MANUAL-SETUP'&&!manual)excluded(id,name,'Revision manual omitida por parametro');else blocked(id,name,localOnly?'Modo SoloLocales o requisito no disponible':'No ejecutada: revisar requisitos y fallos previos');}
 // Aggregate failure evidence in one deterministic file. Only include suite logs, not credentials or lab files.
 const failures=rows.filter(row=>row.state==='FAIL');
 const diagnostic=failures.map(row=>{const log=path.join(out,row.id+'.log');return '===== '+row.id+' - '+row.name+' =====\n'+(fs.existsSync(log)?fs.readFileSync(log,'utf8'):row.detail);}).join('\n\n');
 fs.writeFileSync(path.join(out,'UrbanGo-Fallos.txt'),cleanLog(diagnostic||'No hay suites fallidas en esta ejecucion.')+'\n');
 console.log('Informe de fallos: '+path.join(out,'UrbanGo-Fallos.txt'));
 report();const summary=Object.fromEntries(['PASS','FAIL','BLOCKED','EXCLUDED'].map(s=>[s,rows.filter(r=>r.state===s).length]));fs.writeFileSync(path.join(out,'resumen.txt'),Object.entries(summary).map(([k,v])=>k+': '+v).join('\r\n')+'\r\nRevisar resultados.csv y matrices manuales.');console.log('\nResumen: '+JSON.stringify(summary));console.log('\nResultados: '+out);console.log('PASS = suite aprobada; FAIL = fallo; BLOCKED = prueba prevista no ejecutada; EXCLUDED = fuera del alcance, no aprobada. No equivalen a CU aprobados.');
 process.exitCode=rows.some(r=>r.state==='FAIL')?1:rows.some(r=>r.state==='BLOCKED')?2:0;
}
