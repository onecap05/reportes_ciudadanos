// Pruebas funcionales exclusivamente en el laboratorio creado por runner.mjs.
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,pbkdf2Sync} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {db,png,eventually} from '../backend/services/incident-service/tests/ComposeFixtures.mjs';
assert.match(process.env.COMPOSE_PROJECT_NAME||'',/^urbangoqa[0-9a-f]{10}$/);
const lab=spawnSync('docker',['compose','ps','-q','postgres'],{encoding:'utf8'});
assert.equal(lab.status,0);const labels=spawnSync('docker',['inspect','--format','{{index .Config.Labels "com.docker.compose.project"}}',lab.stdout.trim()],{encoding:'utf8'});
assert.equal(labels.stdout.trim(),process.env.COMPOSE_PROJECT_NAME,'No es el laboratorio');
const base='http://127.0.0.1:8080/api', identity='/identity', suffix=randomUUID().slice(0,8), password='Fixture-'+randomUUID()+'a1!';
async function call(method,url,expected,body,token,headers={}){
 const file=body instanceof FormData;const r=await fetch(base+url,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body&&!file?{'Content-Type':'application/json'}:{}),...headers},body:body===undefined?undefined:file?body:JSON.stringify(body)});
 const data=r.headers.get('content-type')?.includes('json')?await r.json():Buffer.from(await r.arrayBuffer());
 assert.ok([expected].flat().includes(r.status),`${method} ${url}: HTTP ${r.status}; esperado ${expected}`);return {data,headers:r.headers};
}
const get=(url,expected,token)=>call('GET',url,expected,undefined,token);
const post=(url,expected,body,token)=>call('POST',url,expected,body,token);
async function code(email,subject){return eventually(async()=>{let list=await fetch('http://127.0.0.1:8025/api/v1/messages').then(r=>r.json());let m=list.messages?.find(x=>x.Subject.includes(subject)&&x.To.some(t=>t.Address===email));if(!m)return;let msg=await fetch('http://127.0.0.1:8025/api/v1/message/'+m.ID).then(r=>r.json());return /\b\d{6}\b/.exec(msg.Text)?.[0];},'correo de prueba en Mailpit');}
async function login(email,p=password){return (await post(identity+'/login',200,{email,password:p})).data.accessToken;}
if(process.argv[2]==='account'){
 const email='qa-account-'+suffix+'@example.test';
 await post(identity+'/register',400,{name:'',surname:'Prueba',email:'invalido',password:'x'});
 await post(identity+'/register',202,{email,password,name:'Cuenta',surname:'Prueba'});
 const verification=await code(email,'Verifica');
 await post(identity+'/verify-email',200,{email,code:verification});
 let token=await login(email);let profile=(await get(identity+'/me',200,token)).data;assert.equal(profile.emailVerified,true);
 const edited=(await call('PUT',identity+'/me',200,{name:'Nombre',surname:'Prueba',preferredMunicipalityId:null,updates:true},token)).data;assert.equal(edited.name,'Nombre');
 await get('/notifications/inbox',200,token);await call('PUT','/notifications/preferences',200,{statusUpdates:false},token);assert.equal((await get('/notifications/preferences',200,token)).data.statusUpdates,false);await call('PUT','/notifications/preferences',200,{statusUpdates:true},token);
 await post(identity+'/forgot-password',202,{email});let reset=await code(email,'Recupera');const second='Fixture-'+randomUUID()+'b2!';
 await post(identity+'/reset-password',200,{email,code:reset,newPassword:second});await get(identity+'/me',401,token);token=await login(email,second);
 const third='Fixture-'+randomUUID()+'c3!';await post(identity+'/change-password',200,{currentPassword:second,newPassword:third},token);await get(identity+'/me',401,token);
 const bheaders={Origin:'http://127.0.0.1:5173','X-UrbanGo-Browser':'1'};
 let browser=await call('POST',identity+'/browser/login',200,{email,password:third},undefined,bheaders);
 const cookie=browser.headers.get('set-cookie');assert.match(cookie,/httponly/i);assert.match(cookie,/samesite=strict/i);assert.equal(browser.data.refreshToken,undefined);
 let refreshed=await call('POST',identity+'/browser/refresh',200,undefined,undefined,{...bheaders,Cookie:cookie.split(';')[0]});assert.equal(refreshed.data.userId,browser.data.userId);assert.notEqual(refreshed.headers.get('set-cookie').split(';')[0],cookie.split(';')[0]);
 await call('POST',identity+'/browser/logout',204,{sessionId:refreshed.data.sessionId},undefined,{...bheaders,Cookie:refreshed.headers.get('set-cookie').split(';')[0]});await get(identity+'/me',401,refreshed.data.accessToken);
 console.log('OK registro, verificación, perfil, preferencias, recuperación, cambio de contraseña y sesión.');
} else if(process.argv[2]==='crew'){
 const m='758e8050-dd8a-4d87-b831-8a690b2cbe8c', otherM='7ae8b850-8739-430e-b72e-622007b66c8b';
 const ids=Array.from({length:5},()=>randomUUID());const [manager,leader,member,foreign,citizen]=ids;
 const emails=ids.map(x=>'qa-'+x+'@example.test');const salt=randomBytes(16),hash=['pbkdf2-sha256','600000',salt.toString('base64'),pbkdf2Sync(password,salt,600000,32,'sha256').toString('base64')].join('$');
 db('identity_db','INSERT INTO users ("Id","Email","NormalizedEmail","PasswordHash","Name","Surname","EmailVerified","IsActive","CreatedAt") VALUES '+ids.map((x,i)=>`('${x}','${emails[i]}','${emails[i].toUpperCase()}','${hash}','Cuenta','Prueba',true,true,now())`).join(','));
 db('identity_db','INSERT INTO municipal_role_assignments ("UserId","MunicipalityId","Role","AssignedAt") VALUES '+[[manager,m,'municipal'],[leader,m,'worker'],[member,m,'worker'],[foreign,otherM,'worker']].map(([u,mu,r])=>`('${u}','${mu}','${r}',now())`).join(','));
 const [mt,lt,wt,ft,ct]=await Promise.all(emails.map(e=>login(e)));
 const municipal='/incidents/municipalities/'+m, w='/incidents/worker/municipalities/'+m;
 const crewInput={name:'Pavimentación QA '+suffix,leaderId:leader,memberIds:[leader,member]};
 const crew=(await post(municipal+'/crews',201,crewInput,mt)).data;
 assert.equal(crew.memberIds.length,2);assert.equal((await get(municipal+'/crews/'+crew.id,200,mt)).data.id,crew.id);
 const edited=(await call('PUT',municipal+'/crews/'+crew.id,200,{...crewInput,name:crewInput.name+' 2',revision:crew.revision},mt)).data;
 const suspended=(await post(municipal+'/crews/'+crew.id+'/state',200,{isActive:false,revision:edited.revision},mt)).data;assert.equal(suspended.isActive,false);
 const active=(await post(municipal+'/crews/'+crew.id+'/state',200,{isActive:true,revision:suspended.revision},mt)).data;assert.equal(active.isActive,true);
 assert.ok((await get(municipal+'/crews/'+crew.id+'/history',200,mt)).data.length>=3);
 const report=(await post('/incidents/reports',201,{title:'Reparación QA '+suffix,description:'Reporte de prueba de cuadrilla',categoryCode:'pothole',latitude:19.530,longitude:-96.920},ct)).data;
 assert.equal(report.municipalityId,m);let incident=municipal+'/incidents/'+report.incidentId;
 const community='/community/incidents/'+report.incidentId;
 await eventually(async()=>{const r=await fetch(base+community+'/summary',{headers:{Authorization:'Bearer '+ct},signal:AbortSignal.timeout(5000)});return r.status===200;},'proyección comunitaria');
 await post(community+'/confirmations',200,{},wt);
 for(let i=0;i<3;i++){await post(community+'/confirmations',403,{},ct);await post(community+'/confirmations',409,{},wt);}
 assert.equal((await get(community+'/summary',200,wt)).data.confirmations,1);
 const alerts=(await get('/community/municipalities/'+m+'/alerts?days=1',200,mt)).data.items;
 assert.ok(alerts.some(x=>x.incidentId===report.incidentId&&x.reason==='own'));
 assert.ok(alerts.some(x=>x.incidentId===report.incidentId&&x.reason==='duplicate'));
 console.log('OK confirmación válida, rechazo de voto propio y duplicado, alertas comunitarias.');
 let current=(await get(incident,200,mt)).data;current=(await post(incident+'/status',200,{revision:current.revision,status:'InReview'},mt)).data;
 let order=(await post(incident+'/orders',201,{revision:current.revision,workerId:leader,crewId:crew.id},mt)).data;assert.equal(order.crewId,crew.id);
 const work=w+'/orders/'+order.id;assert.equal((await get(work,200,lt)).data.order.id,order.id);assert.equal((await get(work,200,wt)).data.order.id,order.id);await get(work,403,ft);
 if(process.argv.includes('--routing')){
  for(const criterion of ['efficient','priority']){
   const preview=(await post(municipal+'/routes/preview',200,{start:{latitude:19.529,longitude:-96.919},end:{latitude:19.531,longitude:-96.918},orderIds:[order.id],criterion,fixedOrder:false},mt)).data;
   assert.equal(preview.status,'complete');assert.ok(preview.totalDistanceMeters>0);assert.ok(preview.geometry.coordinates.length>2);
   if(criterion==='efficient'){const itinerary=(await post(municipal+'/routes',201,{id:randomUUID(),preview},mt)).data;let published=(await post(municipal+'/routes/'+itinerary.id+'/publish',200,{revision:itinerary.revision},mt)).data;assert.equal(published.state,'Published');await get(w+'/routes/'+itinerary.id,200,lt);await post(municipal+'/routes/'+itinerary.id+'/cancel',200,{revision:published.revision},mt);}
  }
  console.log('OK cálculo por calles reales, criterios, guardado, publicación y cancelación.');
 }
 order=(await post(work+'/start',200,{revision:order.revision},wt)).data;order=(await post(work+'/progress',200,{revision:order.revision,progress:50,observation:'Avance de prueba'},wt)).data;
 order=(await post(municipal+'/orders/'+order.id+'/reassign',200,{revision:order.revision,workerId:leader,observation:'Cambio de equipo de prueba'},mt)).data;assert.equal(order.progress,50);await get(work,404,wt);
 const form=new FormData();form.set('file',new Blob([png(80)],{type:'image/png'}),'reparacion.png');
 await post(work+'/complete',409,{revision:order.revision},lt);await post(work+'/resolution-photo?revision='+order.revision,200,form,lt);await get(municipal+'/orders/'+order.id+'/resolution-photo',200,mt);
 order=(await post(work+'/complete',200,{revision:order.revision,observation:'Terminada'},lt)).data;assert.equal(order.status,'Completed');current=(await get(incident,200,mt)).data;assert.equal((await post(incident+'/status',200,{revision:current.revision,status:'Resolved'},mt)).data.status,'Resolved');
 const notices=await eventually(async()=>{let n=(await get('/notifications/inbox',200,ct)).data;return n.find(x=>x.incidentId===report.incidentId&&x.kind==='incident-resolved');},'notificación final');await call('PUT','/notifications/inbox/'+notices.id+'/read',204,undefined,ct);assert.ok((await get('/notifications/inbox/'+notices.id,200,ct)).data.readAt);
 const metrics='/community/municipalities/'+m+'/metrics';
 await get(metrics,401);await get(metrics+'?days=0',400,mt);await get(metrics+'?days=91',400,mt);
 for(const days of [1,7,30,90]){const v=(await get(metrics+'?days='+days,200,mt)).data;assert.equal(v.municipalityId,m);assert.equal(v.daily.length,days);assert.equal(v.daily.reduce((sum,x)=>sum+x.confirmations,0),v.confirmations);assert.ok(v.participants<=v.confirmations);}
 console.log('OK cuadrilla, historial, orden compartida, reasignación sin pérdida, foto, resolución, notificación leída y consistencia de métricas.');
}else if(process.argv[2]==='manual'){
 assert.ok(process.env.QA_MANUAL_FILE);
 const roles=['admin','municipal','worker1','worker2','ciudadano1','ciudadano2','municipal-coatepec','worker-coatepec'];
 const users=roles.map(role=>({role,id:randomUUID(),email:'manual-'+role+'-'+suffix+'@example.test',password:'QA-'+randomUUID()+'a1!'}));
 const m='758e8050-dd8a-4d87-b831-8a690b2cbe8c', c='7ae8b850-8739-430e-b72e-622007b66c8b';
 for(const u of users){const salt=randomBytes(16);const hash=['pbkdf2-sha256','600000',salt.toString('base64'),pbkdf2Sync(u.password,salt,600000,32,'sha256').toString('base64')].join('$');
 db('identity_db',`INSERT INTO users ("Id","Email","NormalizedEmail","PasswordHash","Name","Surname","EmailVerified","IsActive","CreatedAt") VALUES ('${u.id}','${u.email}','${u.email.toUpperCase()}','${hash}','Cuenta','Prueba',true,true,now())`);
 if(u.role==='admin')db('identity_db',`INSERT INTO system_administrators ("UserId","GrantedAt") VALUES ('${u.id}',now())`);
 else if(u.role.startsWith('municipal')||u.role.startsWith('worker'))db('identity_db',`INSERT INTO municipal_role_assignments ("UserId","MunicipalityId","Role","AssignedAt") VALUES ('${u.id}','${u.role.endsWith('coatepec')?c:m}','${u.role.startsWith('municipal')?'municipal':'worker'}',now())`);
 }
 writeFileSync(process.env.QA_MANUAL_FILE,'Cuentas FICTICIAS del laboratorio. No corresponden a tu instalacion original.\n'+users.map(u=>`${u.role} | ${u.email} | ${u.password}`).join('\n')+'\n');
 console.log('OK cuentas ficticias preparadas. Consultar el archivo local de cuentas.');
}else throw Error('Modo desconocido');
