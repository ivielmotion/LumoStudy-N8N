import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const implementation = (await readFile(new URL('generation.mjs', import.meta.url), 'utf8')).replace(/^export /gm, '');
const nodes = [];
const connections = {};
const identifier = name => {
  const value = createHash('sha256').update('lumostudy-direct-v1:' + name).digest('hex');
  return [value.slice(0,8),value.slice(8,12),'4'+value.slice(13,16),'a'+value.slice(17,20),value.slice(20,32)].join('-');
};
const expr = content => '={{ ' + content + ' }}';
const add = (name, type, version, position, parameters, options = {}) => {
  nodes.push({ id: identifier(name), name, type: 'n8n-nodes-base.' + type, typeVersion: version, position, parameters, ...options });
  return name;
};
const connect = (from, to, branch = 0) => {
  const exits = (connections[from] ??= { main: [] }).main;
  while (branch >= exits.length) exits.push([]);
  exits[branch].push({ node: to, type: 'main', index: 0 });
};
const code = (name, position, jsCode) => add(name, 'code', 2, position, { jsCode });
const when = (name, position, leftValue) => add(name, 'if', 2.2, position, {
  conditions: {
    options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
    conditions: [{ id: identifier(name + ':condición'), leftValue: expr(leftValue), rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }],
    combinator: 'and',
  },
});
const headers = values => ({ sendHeaders: true, headerParameters: { parameters: Object.entries(values).map(([name, value]) => ({ name, value })) } });
const databaseUrl = name => expr("$env.LUMO_SUPABASE_URL.replace(/\\/$/, '') + '/rest/v1/rpc/" + name + "'");
const serviceHeaders = headers({
  apikey: expr('$env.LUMO_SUPABASE_SERVICE_ROLE_KEY'),
  Authorization: expr("'Bearer ' + $env.LUMO_SUPABASE_SERVICE_ROLE_KEY"),
});
const request = (name, position, { url, method, headerValues, body, timeout = 15000, tolerant = true, retry = false }) => add(name, 'httpRequest', 4.2, position, {
  url, method, ...headerValues,
  ...(body ? { sendBody: true, specifyBody: 'json', jsonBody: expr('JSON.stringify(' + body + ')') } : {}),
  options: { timeout, response: { response: { fullResponse: true, neverError: tolerant, responseFormat: 'json' } } },
}, retry ? { retryOnFail: true, maxTries: 3, waitBetweenTries: 5000, onError: 'continueRegularOutput' } : {});
const response = (name, position) => add(name,'respondToWebhook',1.4,position,{
  respondWith:'json', responseBody:expr('$json.receipt'), options:{responseCode:expr('$json.statusCode')},
});

const hook = add('Subir TXT a una lección', 'webhook', 2.1, [0, 120], {
  httpMethod: 'POST', path: 'lumostudy-direct-v1', responseMode: 'responseNode',
  options: { allowedOrigins: process.env.LUMO_APP_ORIGIN || '*' },
}, { webhookId: '7d8e9802-0fbe-4725-8dba-a03cf185a141' });
const read = code('Leer archivo y lección', [220, 120], String.raw`
const input = $input.first();
const body = input.json.body ?? {};
const authorization = input.json.headers?.authorization;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const reject = (statusCode,error) => [{json:{valid:false,statusCode,receipt:{error}}}];
if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) return reject(401,'Inicia sesión para subir el TXT.');
if (typeof body.lesson_id !== 'string' || !uuid.test(body.lesson_id)) return reject(400,'Lección inválida.');
const files = Object.keys(input.binary ?? {});
if (files.length !== 1 || !input.binary[files[0]].fileName?.toLowerCase().endsWith('.txt')) {
  return reject(400,'Adjunta un solo archivo TXT.');
}
let source;
try {
  const buffer = await this.helpers.getBinaryDataBuffer(0, files[0]);
  if (buffer.length > 500000) return reject(413,'El TXT supera el límite de carga.');
  source = buffer.toString('utf8');
  if (!Buffer.from(source,'utf8').equals(buffer)) return reject(400,'El archivo debe estar guardado como texto UTF-8.');
  source = source.replace(/\r\n?/g,'\n').trim();
} catch {
  return reject(400,'El archivo debe estar guardado como texto UTF-8.');
}
if (!source || source.length > 120000) return reject(400,'El TXT está vacío o supera el tamaño permitido.');
return [{json:{valid:true,lesson_id:body.lesson_id,source,authorization}}];
`);
const validUpload = when('¿Carga válida?', [440, 120], '$json.valid === true');
const invalidUpload = response('Responder carga inválida', [670, -80]);
const auth = request('Verificar sesión en Supabase', [670, 120], {
  url: expr("$env.LUMO_SUPABASE_URL.replace(/\\/$/, '') + '/auth/v1/user'"), method:'GET',
  headerValues:headers({apikey:expr('$env.LUMO_SUPABASE_PUBLISHABLE_KEY'), Authorization:expr('$json.authorization')}), retry:true,
});
const owner = code('Preparar registro del trabajo', [890,120], `
const supplied = $('Leer archivo y lección').first().json;
const response = $input.first().json;
if (response.statusCode !== 200 || typeof response.body?.id !== 'string') {
  const unauthorized = [401,403].includes(response.statusCode);
  return [{json:{valid:false,statusCode:unauthorized?401:503,receipt:{error:unauthorized?'La sesión venció. Vuelve a iniciar sesión.':'No pudimos verificar la sesión. Vuelve a intentar.'}}}];
}
return [{json:{valid:true,owner:response.body.id,lesson_id:supplied.lesson_id,source:supplied.source}}];
`);
const validated = when('¿Sesión válida?', [1110,120], '$json.valid === true');
const unauthorized = response('Responder sesión inválida', [1330,-80]);
const begin = request('Registrar trabajo en Supabase', [1330,120], {
  url:databaseUrl('direct_begin_job'), method:'POST', headerValues:serviceHeaders,
  body:'{p_owner:$json.owner,p_lesson:$json.lesson_id,p_source:$json.source}',
  // A lost response may follow a committed claim. Re-submission reuses its stored id.
});
const receipt = code('Preparar confirmación y estado', [1550,120], `
const response = $input.first().json;
if (response.statusCode !== 200 || typeof response.body?.job_id !== 'string') {
  const denied = [401,403].includes(response.statusCode);
  return [{json:{run:false,statusCode:denied?403:503,receipt:{error:denied?'No tienes acceso a esa lección.':'El guardado no quedó confirmado. Vuelve a intentar.'}}}];
}
const {job_id,status,run,claim_token} = response.body;
return [{json:{run,statusCode:status==='ready'?200:202,receipt:{job_id,status},claim_token}}];
`);
const acknowledged = response('Confirmar antes de generar', [1770,120]);
const pending = when('¿Hay un encargo nuevo?', [1990,120], '$json.run === true');
const split = code('Preparar bloques y formato', [2210,120], implementation + `
const intake = $('Preparar registro del trabajo').first().json;
return splitSource(intake.source).map((text, block) => ({json:{text,block}}));
`);
const provider = request('Generar con API de IA', [2430,120], {
  method:'POST', url:expr('$env.LUMO_AI_URL'),
  headerValues:headers({ Authorization: expr("'Bearer ' + ($env.LUMO_AI_KEY || 'local-only')") }),
  body:'$json.aiRequest', timeout:240000, tolerant:false, retry:true,
});
const model = add('Elegir modelo y armar petición', 'set', 3.4, [2310,-90], {
  mode:'manual',
  assignments:{assignments:[{id:identifier('modelo'),name:'model',value:expr('$env.LUMO_AI_MODEL'),type:'string'}]},
  options:{},
});
// Build the structured request in n8n. Model and endpoint are instance-side settings.
nodes.find(node => node.name === split).parameters.jsCode = implementation + `
const intake = $('Preparar registro del trabajo').first().json;
const model = $('Elegir modelo y armar petición').first().json.model;
if (typeof model !== 'string' || !model) throw new Error('Falta configurar LUMO_AI_MODEL.');
return splitSource(intake.source).map((text, block) => ({json:{text,block,aiRequest:buildRequest(text,model)}}));
`;
const assemble = code('Validar citas por bloque', [2650,120], implementation + `
const intake = $('Preparar registro del trabajo').first().json;
const receipt = $('Preparar confirmación y estado').first().json;
const blocks = $('Preparar bloques y formato').all();
const results = $input.all();
const common = {p_lesson:intake.lesson_id,p_job:receipt.receipt.job_id,p_claim:receipt.claim_token};
const passed = [];
const repairBlocks = [];
try {
  if (results.length !== blocks.length) throw new Error('No se completaron todos los bloques.');
  for (const [index,item] of results.entries()) {
    const {text,block,aiRequest} = blocks[index].json;
    try {
      passed.push({block,draft:parseBlockResponse(item.json,text)});
    } catch (error) {
      if (!item.json.body?.choices?.[0]) throw error;
      repairBlocks.push({block,text,aiRequest:buildRequest(text,aiRequest.model,error.message)});
    }
  }
  if (repairBlocks.length) return [{json:{...common,repair:true,passed,repairBlocks}}];
  const payload = mergeDrafts(passed);
  validateDraft(payload,intake.source);
  return [{json:{...common,p_payload:payload,p_error:null}}];
} catch (error) {
  return [{json:{...common,p_payload:null,p_error:error.message}}];
}
`);
const needsRepair = when('¿Hay un bloque que corregir?', [2860,120], '$json.repair === true');
const repairItems = code('Preparar solo los bloques rechazados', [3070,-110], `
return $input.first().json.repairBlocks.map(block => ({json:block}));
`);
const repair = request('Corregir el contenido con IA', [3280,-110], {
  method:'POST', url:expr('$env.LUMO_AI_URL'),
  headerValues:headers({ Authorization: expr("'Bearer ' + ($env.LUMO_AI_KEY || 'local-only')") }),
  body:'$json.aiRequest', timeout:240000, tolerant:false, retry:true,
});
const repairAssemble = code('Validar la corrección y unir los bloques', [3490,-110], implementation + `
const input = $('Validar citas por bloque').first().json;
const source = $('Preparar registro del trabajo').first().json.source;
const common = {p_lesson:input.p_lesson,p_job:input.p_job,p_claim:input.p_claim};
try {
  const results = $input.all();
  if (results.length !== input.repairBlocks.length) throw new Error('Quedaron bloques sin corregir.');
  const corrected = results.map((item,index) => {
    const {block,text} = input.repairBlocks[index];
    return {block,draft:parseBlockResponse(item.json,text)};
  });
  const payload = mergeDrafts([...input.passed,...corrected].sort((a,b)=>a.block-b.block));
  validateDraft(payload,source);
  return [{json:{...common,p_payload:payload,p_error:null}}];
} catch (error) {
  return [{json:{...common,p_payload:null,p_error:error.message}}];
}
`);
const finish = request('Publicar o guardar el fallo', [3710,120], {
  method:'POST', url:databaseUrl('direct_finish_job'), headerValues:serviceHeaders,
  body:'$json', tolerant:false, retry:true,
});

connect(hook,read); connect(read,validUpload); connect(validUpload,auth); connect(validUpload,invalidUpload,1);
connect(auth,owner); connect(owner,validated); connect(validated,begin); connect(validated,unauthorized,1);
connect(begin,receipt); connect(receipt,acknowledged); connect(acknowledged,pending); connect(pending,model);
connect(model,split); connect(split,provider); connect(provider,assemble); connect(assemble,needsRepair);
connect(needsRepair,repairItems); connect(needsRepair,finish,1);
connect(repairItems,repair); connect(repair,repairAssemble); connect(repairAssemble,finish);

const workflow = {
  id:'LumoDirectV10001', name:'LumoStudy directo · TXT a lección y SMA', active:false,
  nodes, connections, settings:{executionOrder:'v1',saveDataErrorExecution:'none',saveDataSuccessExecution:'none',saveManualExecutions:false,saveExecutionProgress:false},
  pinData:{},
};
await writeFile(process.argv[2] ?? new URL('workflow.json', import.meta.url), JSON.stringify(workflow,null,2) + '\n');
