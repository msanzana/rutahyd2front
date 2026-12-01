import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire('/tmp/v109g7c-js/package.json');
const {JSDOM}=require('jsdom');
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const dom=new JSDOM('<main id="root"></main>',{url:'https://rutahd.example',runScripts:'outside-only'});
const w=dom.window;
w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
w.HTMLElement.prototype.scrollIntoView=function(){};
const tick=()=>new Promise(r=>setTimeout(r,0));
let enabled=true,canWrite=true,canRead=true,listed=0,created=null,previewed=null,selectedCode=null;
w.RutaHDAccesos={isAdmin:()=>false,has:p=>p==='inventario.operaciones.ver'?canRead:canWrite};
w.RutaHDListUI={renderPager:()=>{},action:(label,fn)=>{const b=w.document.createElement('button');b.textContent=label;b.onclick=fn;return b;}};
const origin={id:10,producto_id:7,bodega_id:3,sku:'CI-7',producto:'Producto CI',bodega:'Casa',folio:'000045',cantidad_original:'2.00000000',cantidad_fisica_origen:'3.00000000',cupo_documental:'2.00000000',saldo_solicitable:'1.00000000'};
let selected={...origin};
w.RutaHDApiCatalogos={
 returnCapabilities:async()=>({habilitado:enabled,motivos:[602]}),
 inventoryReturns:async()=>{listed++;return {data:[],last_page:1,current_page:1,total:0};},
 returnOrigins:async()=>({data:[{...origin,cantidad_original:origin.cantidad_fisica_origen}],last_page:1,current_page:1,total:1}),
 returnOrigin:async(id,code)=>{selectedCode=code;return selected;},
 returnPreview:async data=>{previewed=data;return {plan:{disponible_anterior:'5',disponible_actual:'3',fisico_anterior:'8',fisico_actual:'6',cpp_anterior:'500',cpp_actual:'516.66666667',valor_movimiento:'800',referencia_folio:'000045',costo_unitario_snapshot:'400',referencia_pendiente:'0'}};},
 returnCreate:async f=>{created=f;return {id:9};},
 inventoryReturn:async()=>({operacion:{numero_interno:'DEV-9',estado_nombre:'Pendiente',estado_codigo:'INV_PEND_APROBACION',motivo_nombre_snapshot:'Devolución',justificacion:'Respaldo de prueba',revision_tributaria:'PENDIENTE',version:1,referencia_folio:'000045',referencia_kardex_id:10},detalles:[],respaldos:[]})
};
w.eval(read('assets/js/inventario-v104.js'));
const host=w.document.querySelector('#root');
const button=(node,label)=>Array.from(node.querySelectorAll('button')).find(b=>b.textContent===label);
const field=(node,label)=>node.querySelector('[aria-label="'+label+'"]');
const dialog=()=>Array.from(w.document.querySelectorAll('dialog[open]')).at(-1);

await w.RutaHDInventarioV104.inventoryReturns(host);await tick();
button(host,'+ Nueva devolución').click();await tick();let d=dialog();
assert.deepEqual(Array.from(field(d,'Motivo').options).map(o=>o.value),['','602']);
assert.match(field(d,'Motivo').textContent,/Devolución al proveedor/);
field(d,'Motivo').value='602';field(d,'Motivo').dispatchEvent(new w.Event('change'));
button(d,'Buscar documento de origen').click();await tick();
assert.match(dialog().textContent,/Cantidad del movimiento/);
assert.match(dialog().textContent,/no equivale necesariamente al cupo/);
selected={...origin,cupo_documental:'4.00000000',cantidad_original:'4.00000000'};
button(dialog(),'Seleccionar 10').click();await tick();await tick();
assert.match(dialog().textContent,/Cupo documental o saldo incoherente/);
assert.equal(field(d,'Cantidad').value,'');
selected={...origin,saldo_solicitable:'3.00000000'};
button(dialog(),'Seleccionar 10').click();await tick();await tick();
assert.match(dialog().textContent,/Cupo documental o saldo incoherente/);
selected={...origin,cantidad_fisica_origen:'3e0'};
button(dialog(),'Seleccionar 10').click();await tick();await tick();
assert.match(dialog().textContent,/Cantidad documental no válida/);
selected={...origin};
button(dialog(),'Seleccionar 10').click();await tick();await tick();
assert.equal(dialog(),d);assert.equal(selectedCode,602);
assert.match(d.textContent,/Recibido: 3 · Cupo documental: 2 · Saldo solicitable: 1/);
assert.equal(field(d,'Cantidad').value,'1.00000000');
assert.equal(field(d,'Bodega').value,'3');assert.equal(field(d,'Bodega').disabled,true);
button(d,'Revisar ajuste').click();await tick();
assert.equal(previewed.kardex_id,10);assert.equal(previewed.cantidad,'1.00000000');
assert.equal(previewed.motivo_codigo,602);
assert.equal(button(d,'Guardar').disabled,false);
console.log('V109G7C_FRONT_CUPOS_OK');
d.close();
button(host,'+ Nueva devolución').click();await tick();d=dialog();
field(d,'Motivo').value='602';field(d,'Motivo').dispatchEvent(new w.Event('change'));
selected={id:10,producto_id:7,bodega_id:3,sku:'CI-7',producto:'Producto CI',bodega:'Casa',folio:'000045',cantidad_original:'4.00000000',saldo_solicitable:'2.00000000'};
button(d,'Buscar documento de origen').click();await tick();button(dialog(),'Seleccionar 10').click();await tick();await tick();
assert.equal(dialog(),d);assert.match(d.textContent,/Recibido: 4 · Cupo documental: 4 · Saldo solicitable: 2/);
assert.equal(field(d,'Cantidad').value,'2.00000000');
d.close();
console.log('V109G7C_FRONT_COMPATIBILIDAD_OK');
