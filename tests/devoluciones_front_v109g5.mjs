import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire('/tmp/v109g5-js/package.json');
const {JSDOM}=require('jsdom');
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const dom=new JSDOM('<main id="root"></main>',{url:'https://rutahd.example',runScripts:'outside-only'});
const w=dom.window;
w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
w.HTMLElement.prototype.scrollIntoView=function(){};
const tick=()=>new Promise(r=>setTimeout(r,0));
const calls=[];
w.fetch=async(url,options)=>{calls.push([url,options]);return new Response(JSON.stringify({id:9}),{headers:{'Content-Type':'application/json'}});};
w.Response=Response;
w.eval(read('assets/js/catalogos-api.js'));
const client=w.RutaHDApiCatalogos;
client.configure('https://rutahd.example');client.authenticate('abc.def.ghi');
const form=new w.FormData();form.append('cantidad','1');form.append('respaldos[]',new w.File(['test'],'acta.pdf',{type:'application/pdf'}));
await client.returnCreate(form);
assert.equal(calls[0][0],'https://rutahd.example/api/v1/inventario/devoluciones');
assert.equal(calls[0][1].body,form);
assert.equal(calls[0][1].headers.Authorization,'Bearer abc.def.ghi');
assert.equal(calls[0][1].headers['Content-Type'],undefined);
await client.returnOrigins(602,2,'folio');
assert.match(calls[1][0],/\/inventario\/devoluciones\/origenes\?motivo_codigo=602&page=2&buscar=folio$/);
assert.throws(()=>client.returnOrigins(603),/Motivo inválido/);
let enabled=false,canWrite=true,canRead=true,listed=0,created=null,previewed=null,selectedCode=null;
w.RutaHDAccesos={isAdmin:()=>false,has:p=>p==='inventario.operaciones.ver'?canRead:canWrite};
w.RutaHDListUI={renderPager:()=>{},action:(label,fn)=>{const b=w.document.createElement('button');b.textContent=label;b.onclick=fn;return b;}};
const origin={id:10,producto_id:7,bodega_id:3,sku:'CI-7',producto:'Producto CI',bodega:'Casa',folio:'000045',cantidad_original:'4.00000000',saldo_solicitable:'2.00000000'};
w.RutaHDApiCatalogos={
 returnCapabilities:async()=>({habilitado:enabled,motivos:[601,602,605,606,603,602]}),
 inventoryReturns:async()=>{listed++;return {data:[],last_page:1,current_page:1,total:0};},
 returnOrigins:async()=>({data:[origin],last_page:1,current_page:1,total:1}),
 returnOrigin:async(id,code)=>{selectedCode=code;return origin;},
 returnPreview:async data=>{previewed=data;return {plan:{disponible_anterior:'5',disponible_actual:'3',fisico_anterior:'8',fisico_actual:'6',cpp_anterior:'500',cpp_actual:'516.66666667',valor_movimiento:'800',referencia_folio:'000045',costo_unitario_snapshot:'400',referencia_pendiente:'0'}};},
 returnCreate:async f=>{created=f;return {id:9};},
 inventoryReturn:async()=>({operacion:{numero_interno:'DEV-9',estado_nombre:'Pendiente',estado_codigo:'INV_PEND_APROBACION',motivo_nombre_snapshot:'Devolución',justificacion:'Respaldo de prueba',revision_tributaria:'PENDIENTE',version:1,referencia_folio:'000045',referencia_kardex_id:10},detalles:[],respaldos:[]})
};
w.eval(read('assets/js/inventario-v104.js'));
const host=w.document.querySelector('#root');
const button=(node,label)=>Array.from(node.querySelectorAll('button')).find(b=>b.textContent===label);
const field=(node,label)=>node.querySelector('[aria-label="'+label+'"]');
const dialog=()=>Array.from(w.document.querySelectorAll('dialog[open]')).at(-1);
await w.RutaHDInventarioV104.inventoryReturns(host);assert.match(host.textContent,/Módulo no disponible/);assert.equal(listed,0);
enabled=true;canRead=false;await w.RutaHDInventarioV104.inventoryReturns(host);assert.equal(listed,0);
canRead=true;canWrite=false;await w.RutaHDInventarioV104.inventoryReturns(host);await tick();assert.equal(button(host,'+ Nueva devolución'),undefined);
canWrite=true;await w.RutaHDInventarioV104.inventoryReturns(host);await tick();
button(host,'+ Nueva devolución').click();await tick();
let d=dialog();
assert.equal(field(d,'Código').value,'Automático');assert.equal(field(d,'Código').disabled,true);
assert.deepEqual(Array.from(field(d,'Motivo').options).map(o=>o.value),['','601','602','605','606']);
assert.equal(button(d,'Buscar documento de origen').disabled,true);
field(d,'Motivo').value='602';field(d,'Motivo').dispatchEvent(new w.Event('change'));
button(d,'Buscar documento de origen').click();await tick();
button(dialog(),'Seleccionar 10').click();await tick();await tick();
d=dialog();assert.equal(selectedCode,602);assert.equal(field(d,'Bodega').value,'3');assert.equal(field(d,'Bodega').disabled,true);
assert.equal(field(d,'Cantidad').value,'2.00000000');
button(d,'Revisar ajuste').click();await tick();
assert.equal(previewed.kardex_id,10);assert.equal(previewed.motivo_codigo,602);assert.equal(previewed.producto_id,7);
assert.equal(button(d,'Guardar').disabled,false);
field(d,'Motivo').value='605';field(d,'Motivo').dispatchEvent(new w.Event('change'));
assert.equal(button(d,'Guardar').disabled,true);assert.equal(button(d,'Revisar ajuste').disabled,true);
field(d,'Motivo').value='602';field(d,'Motivo').dispatchEvent(new w.Event('change'));
button(d,'Buscar documento de origen').click();await tick();button(dialog(),'Seleccionar 10').click();await tick();await tick();d=dialog();
button(d,'Revisar ajuste').click();await tick();
field(d,'Cantidad').value='1';field(d,'Cantidad').dispatchEvent(new w.Event('input'));assert.equal(button(d,'Guardar').disabled,true);
button(d,'Revisar ajuste').click();await tick();
field(d,'Justificación obligatoria').value='Respaldo de prueba CI';
Object.defineProperty(field(d,'Respaldos (PDF, JPG, PNG)'),'files',{value:[new w.File(['test'],'acta.pdf',{type:'application/pdf'})]});
button(d,'Guardar').click();await tick();await tick();
assert.equal(created.get('kardex_id'),'10');assert.equal(created.get('motivo_codigo'),'602');assert.equal(created.get('cantidad'),'1');
assert.equal(created.getAll('respaldos[]').length,1);
d=dialog();assert.match(d.textContent,/000045/);assert.ok(button(d,'Aprobar'));assert.ok(button(d,'Anular'));assert.equal(button(d,'Confirmar devolución'),undefined);
d.close();
assert.doesNotMatch(read('index.html'),/data-nav="bodega_devoluciones"/);
console.log('V109G5_FRONT_OK');
