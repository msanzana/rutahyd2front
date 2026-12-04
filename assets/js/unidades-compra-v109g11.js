/* Ruta H&D G11: conversiones comerciales exactas, stock siempre en base. */
(function(g){
'use strict';
const trim=x=>String(x??'').replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
function exacto(v,i,d){
 const s=String(v??'');
 if(!new RegExp('^(?:0|[1-9][0-9]{0,'+(i-1)+'})(?:\\.[0-9]{1,'+d+'})?$').test(s))
   throw Error('Ingrese decimales válidos, sin separadores de miles.');
 const [a,b='']=s.split('.');
 return BigInt(a)*10n**BigInt(d)+BigInt(b.padEnd(d,'0'));
}
const fmt=(n,d)=>{const s=n.toString().padStart(d+1,'0');return s.slice(0,-d)+'.'+s.slice(-d);};
function normalizar(data,orden=false){
 const f=exacto(data.factor,12,3),q=exacto(data.cantidad_documentada_comercial,6,3);
 const r=orden?0n:exacto(data.cantidad_recibida_comercial,6,3);
 const c=exacto(data.costo_comercial,11,4);
 if(f<=0n||q<=0n||(orden&&c<=0n))throw Error('Factor, cantidad y costo de la orden deben ser positivos.');
 if(q*f%1000n||r*f%1000n||c*1000n%f)throw Error('La conversión necesita más precisión que la admitida. No se redondeará el valor.');
 const qb=q*f/1000n,rb=r*f/1000n,cb=c*1000n/f;
 if(qb>999999999n||rb>999999999n||cb>99999999999n||qb<=0n)throw Error('La conversión excede el rango permitido.');
 return {cantidad_documentada:fmt(qb,3),cantidad_recibida:fmt(rb,3),costo_unitario_neto:fmt(cb,4)};
}
function snapshot(row,orden=false){
 if(!row?.presentacion_compra_id)return null;
 const out={presentacion_id:String(row.presentacion_compra_id),factor:trim(row.factor_compra_snapshot),
   cantidad_documentada_comercial:trim(row.cantidad_documentada_comercial),costo_comercial:trim(row.costo_comercial)};
 if(!orden)out.cantidad_recibida_comercial=trim(row.cantidad_recibida_comercial);
 normalizar(out,orden);
 return out;
}
// Sugerencia de una presentación, con costo exacto derivado del costo base.
// No altera la línea hasta que el operador confirma la selección.
function sugerir(items,costoBase){
 const p=(items||[]).find(x=>x.preferente===true||Number(x.preferente)===1);
 if(!p)return null;
 const factor=trim(p.factor);
 const unit={presentacion_id:String(p.id),factor,cantidad_documentada_comercial:'1',costo_comercial:''};
 try{
   const f=exacto(factor,12,3),c=exacto(trim(costoBase),7,4);
   if(f<=0n||c<=0n||c*f%1000n)return {unidad_comercial:unit,base:null};
   unit.costo_comercial=fmt(c*f/1000n,4);
   return {unidad_comercial:unit,base:normalizar(unit,true)};
 }catch{return {unidad_comercial:unit,base:null};}
}
// Copia el dato documental de OC, nunca deduce un conteo físico.
function precargarRecepcion(row,todo=false){
 const unit=snapshot(row,true);
 if(!unit)return null;
 const out={...unit,cantidad_recibida_comercial:todo?unit.cantidad_documentada_comercial:'0'};
 return {unidad_comercial:out,base:normalizar(out,false)};
}
function opciones(items,historico){
 const out=(items||[]).filter(x=>x?.id&&x?.factor&&x?.nombre).map(x=>({id:String(x.id),factor:trim(x.factor),nombre:String(x.nombre),codigo_comercial:x.codigo_comercial??null,preferente:x.preferente===true||Number(x.preferente)===1}));
 if(historico?.presentacion_compra_id){
   const id=String(historico.presentacion_compra_id);
   const old={id,factor:trim(historico.factor_compra_snapshot),nombre:String(historico.nombre_presentacion_compra_snapshot)+' (documento)'};
   return [old,...out.filter(x=>x.id!==id)];
 }
 return out;
}
function open({items=[],historico=null,actual=null,orden=false,nombre=''}) {
 return new Promise(resolve=>{
   const choices=opciones(items,historico);
   if(!choices.length){resolve(null);return;}
   const d=document.createElement('dialog');
   d.setAttribute('aria-label','Unidad comercial de '+nombre);
   Object.assign(d.style,{width:'min(480px, 92vw)',maxHeight:'85vh',padding:'20px',borderRadius:'14px',border:'1px solid #d8cbe7',color:'#31263a',background:'#fff'});
   const form=document.createElement('form');form.style.display='grid';form.style.gap='12px';
   const make=(tag,txt)=>{const x=document.createElement(tag);if(txt!==undefined)x.textContent=txt;return x;};
   const title=make('h3','Presentación comercial');title.style.margin='0';
   form.append(title,make('p',nombre||'Producto'));
   const field=(text,input)=>{const l=make('label',text);Object.assign(l.style,{display:'grid',gap:'5px',fontWeight:'600',fontSize:'13px'});Object.assign(input.style,{width:'100%',padding:'9px',border:'1px solid #d6c9e4',borderRadius:'8px',boxSizing:'border-box',background:'#fff',color:'#31263a'});l.append(input);return l;};
   const select=make('select');
   for(const [i,p] of choices.entries()){const o=make('option',p.nombre+' · '+p.factor+' unidades base'+(p.preferente?' · Preferente':'')+(p.codigo_comercial?' · '+p.codigo_comercial:''));o.value=String(i);select.append(o);}
   if(actual){const i=choices.findIndex(p=>p.id===String(actual.presentacion_id)&&p.factor===trim(actual.factor));if(i>=0)select.value=String(i);}
   const input=(step,value)=>{const x=make('input');x.type='number';x.min='0';x.step=step;x.required=true;x.value=value??'';return x;};
   const qty=input('0.001',actual?.cantidad_documentada_comercial),rec=input('0.001',actual?.cantidad_recibida_comercial??'0'),cost=input('0.0001',actual?.costo_comercial);
   form.append(field('Presentación',select),field(orden?'Cantidad de presentaciones solicitada':'Cantidad de presentaciones documentada',qty));
   if(!orden)form.append(field('Cantidad de presentaciones recibida',rec));
   form.append(field('Costo neto por presentación',cost));
   const preview=make('p','');preview.setAttribute('role','status');preview.style.margin='0';preview.style.fontVariantNumeric='tabular-nums';form.append(preview);
   const footer=make('div');Object.assign(footer.style,{display:'flex',justifyContent:'flex-end',gap:'10px'});
   const cancel=make('button','Cancelar');cancel.type='button';cancel.className='button ghost';cancel.onclick=()=>d.close();
   const apply=make('button','Aplicar');apply.type='submit';apply.className='button primary';footer.append(cancel,apply);form.append(footer);
   let result=null;
   function evaluate(){
     const p=choices[Number(select.value)];
     if(!p)throw Error('Seleccione una presentación.');
     const unit={presentacion_id:p.id,factor:p.factor,cantidad_documentada_comercial:qty.value,costo_comercial:cost.value};
     if(!orden)unit.cantidad_recibida_comercial=rec.value;
     return {unidad_comercial:unit,base:normalizar(unit,orden),nombre:p.nombre};
   }
   function update(){
     try{const x=evaluate();preview.textContent='Base documentada: '+x.base.cantidad_documentada+(orden?'':' · Base recibida: '+x.base.cantidad_recibida)+' · Costo base: $'+x.base.costo_unitario_neto;preview.style.color='#53406d';apply.disabled=false;}
     catch(e){preview.textContent=e.message;preview.style.color='#a12645';apply.disabled=true;}
   }
   for(const x of [select,qty,rec,cost])x.addEventListener('input',update);
   form.onsubmit=e=>{e.preventDefault();try{result=evaluate();d.close();}catch(err){preview.textContent=err.message;}};
   d.append(form);document.body.append(d);d.addEventListener('close',()=>{d.remove();resolve(result);},{once:true});d.showModal();update();
 });
}
g.RutaHDUnidadesCompra=Object.freeze({normalizar,snapshot,opciones,open,sugerir,precargarRecepcion});
})(window);
