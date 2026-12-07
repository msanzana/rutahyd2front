/* V109 · perfiles: listado estándar y editor jerárquico dinámico. */
(() => {
 'use strict';
 const api=()=>window.RutaHDApiCatalogos, acl=()=>window.RutaHDAccesos, ui=()=>window.RutaHDListUI;
 const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=String(text);return n;};
 const btn=(name,cls,fn)=>{const b=el('button','button '+cls,name);b.type='button';b.addEventListener('click',fn);return b;};
 const norm=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es-CL');
 const labelKey=s=>String(s).replace(/_/g,' ').replace(/^./,c=>c.toUpperCase());
 const actionNames={ver:'Ver',gestionar:'Gestionar',aprobar:'Aprobar',confirmar:'Confirmar',anular:'Anular',revisar_tributaria:'Revisión tributaria'};
 const node=(key,label)=>({key,label,children:new Map(),kind:'menu',permission:null,sub:null,note:''});
 function buildTree(data,nav){
  const root=node('root',''), paths=new Map(), cats=new Map();
  const step=(key,label)=>({key,label});
  const ensure=(path)=>{let n=root;for(const p of path){if(!n.children.has(p.key))n.children.set(p.key,node(p.key,p.label));n=n.children.get(p.key);}return n;};
  const menuPath=(key,label,parent)=>[...parent,step(key,label)];
  const caption=b=>b.querySelector('span')?.textContent.trim()||b.textContent.trim()||b.dataset.nav||'Opciones';
  const visited=new Set();
  function scan(container,parent=[]){
   if(!container||visited.has(container))return;visited.add(container);
   for(const item of container.children){
    if(item.classList.contains('nav-group')){
     const head=item.querySelector(':scope > .nav-parent > [data-nav]');
     if(!head)continue;
     const p=menuPath('nav:'+head.dataset.nav,caption(head),parent);
     ensure(p).kind='group';paths.set(head.dataset.nav,p);
     const control=item.querySelector(':scope > .nav-parent > [aria-controls]');
     const target=control&&document.getElementById(control.getAttribute('aria-controls'));
     scan(target,p);continue;
    }
    if(item.matches('button[data-nav],button[data-admin-catalog]')){
     const c=item.dataset.adminCatalog||item.dataset.catalogKey;
     const key=item.dataset.nav||('catalogos.'+c);
     const p=menuPath('menu:'+key,caption(item),parent);
     ensure(p);paths.set(key,p);if(c)cats.set(c,p);
     continue;
    }
    const toggle=item.querySelector(':scope > button[aria-controls]');
    if(toggle){
     const p=menuPath('branch:'+toggle.getAttribute('aria-controls'),caption(toggle),parent);
     ensure(p).kind='group';scan(document.getElementById(toggle.getAttribute('aria-controls')),p);
    }else if(item.children.length)scan(item,parent);
   }
  }
  scan(nav);
  const group=(k,title)=>paths.get(k)||[step('fallback:'+k,title)];
  // Las rutas del menú solo aportan jerarquía visual; jamás crean permisos.
  const basePaths={
   'productos':group('productos','Productos').slice(0,1),
   'compras':group('compras','Compras').slice(0,1),
   'clientes':group('clientes','Clientes').slice(0,1),
   'ventas':group('ventas','Ventas'),
   'inventario':group('bodega','Bodega'),
   'inventario.operaciones':[...group('bodega','Bodega'),step('shared:ops','Permisos compartidos de operaciones')],
   'inventario.catalogos':group('administracion_inventario','Catálogos de inventario'),
   'inventario.sucursales':group('administracion_sucursales','Sucursales'),
   'sucursales.accesos':[...group('administracion_sucursales','Sucursales'),step('shared:access','Accesos por sucursal')],
   'administracion.documentos':group('administracion_documentos','Documentos'),
  };
  for(const p of data.permisos){
   const code=String(p.codigo),parts=code.split('.'),action=parts.pop()||code,prefix=parts.join('.');
   let path=basePaths[prefix];
   if(prefix.startsWith('productos.catalogos.')){
    const key=prefix.slice('productos.catalogos.'.length);
    path=cats.get(key)||[...basePaths.productos,step('catalogos','Catálogos'),step('catalog:'+key,labelKey(key))];
   }
   if(!path){
    path=[step('other','Otros permisos registrados'),...parts.map((x,i)=>step('prefix:'+parts.slice(0,i+1).join('.'),labelKey(x)))];
   }
   const n=ensure([...path,step('perm:'+code,actionNames[action]||labelKey(action))]);
   n.kind='permission';n.permission=p;n.note=code;
  }
  const subPaths={
   productos_listado:group('productos','Productos'),
   proveedores_listado:group('proveedores','Proveedores'),
   proveedores_productos:group('proveedores_productos','Productos de proveedores')
  };
  for(const [k,title] of Object.entries(data.submodulos||{})){
   const p=subPaths[k]||[step('other-sub','Submódulos'),step('sub:'+k,title)];
   const n=ensure(p);n.sub=k;n.kind='sub';n.note='Requiere '+(data.bases?.[k]||'permiso general');
  }
  for(const key of ['usuarios','perfiles']){
   if(paths.has(key)){const n=ensure(paths.get(key));n.kind='reserved';n.note='Solo administración';}
  }
  // N niveles: no hay una profundidad máxima fijada en el modelo.
  function classify(n,depth){
   if(n.kind==='menu'&&n.children.size)n.kind='group';
   if(n.kind==='menu')n.note='Sin permiso independiente; sujeto a los permisos generales y guardas.';
   n.depth=depth;for(const c of n.children.values())classify(c,depth+1);
  }
  classify(root,-1);return root;
 }
 function mount(parent){
  if(!parent)return;
  const root=el('section','surface-panel hd-profile-panel');root.id='rolesArbol';parent.append(root);
  const h=el('h2','','Perfiles y permisos'),status=el('p','catalog-footnote');status.setAttribute('role','status');
  root.append(h,status);
  if(!acl()?.authenticated()||!acl()?.isAdmin()){status.textContent='Acceso reservado a administración.';return;}
  let data=null,selected=null,page=1,query='',loading=false,dialog=null;
  const show=(text,error=false)=>{status.textContent=text;status.setAttribute('role',error?'alert':'status');};
  const toolbar=el('div','hd-profile-toolbar'), search=el('input'),select=el('select');
  search.type='search';search.placeholder='Buscar perfiles…';search.setAttribute('aria-label','Buscar perfiles');
  const sl=el('label','field hd-profile-select');sl.append(el('span','','Perfil'),select);
  select.setAttribute('aria-label','Seleccionar perfil');
  const editSelected=btn('Editar','ghost',()=>{const r=data?.roles.find(x=>String(x.id)===select.value);if(r)open(r);});
  const create=btn('+ Nuevo perfil','primary',()=>open(null));
  toolbar.append(sl,editSelected,search,create);root.append(toolbar);
  const top=el('nav','list-pagination'),bottom=el('nav','list-pagination');top.setAttribute('aria-label','Paginación superior');bottom.setAttribute('aria-label','Paginación inferior');
  const wrap=el('div','catalog-table-scroll'),table=el('table','catalog-table normalized-table');
  const head=el('thead'),hr=el('tr');for(const t of ['Código','Perfil','Descripción','Permisos','Acciones'])hr.append(el('th','',t));
  head.append(hr);const body=el('tbody');table.append(head,body);wrap.append(table);root.append(top,wrap,bottom);
  function filter(){return (data?.roles||[]).filter(r=>norm([r.id,r.codigo,r.nombre,r.descripcion].join(' ')).includes(norm(query)));}
  function paint(){
   if(!data||!root.isConnected)return;
   const opts=data.roles,rows=filter(),size=25,pages=Math.max(1,Math.ceil(rows.length/size));
   page=Math.min(page,pages);
   select.replaceChildren();const empty=el('option','','Seleccionar perfil…');empty.value='';select.append(empty);
   for(const r of opts){const o=el('option','',r.nombre);o.value=String(r.id);select.append(o);}
   select.value=selected===null?'':String(selected);
   editSelected.disabled=!opts.some(r=>String(r.id)===select.value);
   create.disabled=loading||!data;
   body.replaceChildren();
   for(const r of rows.slice((page-1)*size,page*size)){
    const tr=el('tr');if(String(r.id)===String(selected))tr.classList.add('hd-profile-selected');
    tr.append(el('td','',r.id),el('td','',r.nombre),el('td','',r.descripcion||'—'),
      el('td','',r.editable?String(r.permisos.length):'Administrador protegido'));
    const td=el('td','list-action-cell');
    td.append(ui().action((r.editable?'Editar ':'Ver ')+r.nombre,()=>{selected=r.id;paint();open(r);},{kind:r.editable?'editar':'ver'}));tr.append(td);body.append(tr);
   }
   if(!rows.length){const tr=el('tr'),td=el('td','','No hay perfiles para mostrar.');td.colSpan=5;tr.append(td);body.append(tr);}
   const go=n=>{if(n===page)return;page=n;paint();root.scrollIntoView({block:'start',behavior:'smooth'});};
   for(const nav of [top,bottom])ui().renderPager(nav,{page,pages,total:rows.length,label:'perfiles',onPage:go,autoTop:false});
  }
  function apply(q){query=q;search.value=q;page=1;paint();}
  search.addEventListener('input',()=>apply(search.value));ui().registerSearch(root,q=>apply(q),'Buscar perfiles…');
  select.addEventListener('change',()=>{
   selected=select.value||null;if(selected!==null){query='';search.value='';page=1+Math.floor(data.roles.findIndex(r=>String(r.id)===selected)/25);}
   paint();
  });
  async function load(){
   if(loading)return;loading=true;create.disabled=true;show('Cargando perfiles…');
   try{const result=await api().profilesTree();if(!root.isConnected)return;
    if(!Array.isArray(result.roles)||!Array.isArray(result.permisos)||!result.submodulos)throw Error('Respuesta de perfiles inválida');
    data=result;if(!data.roles.some(r=>String(r.id)===String(selected)))selected=null;
    show('');paint();
   }catch(e){show(e.message||'No fue posible consultar perfiles.',true);}
   finally{loading=false;if(data&&root.isConnected)paint();}
  }
  function open(role){
   if(!data||dialog||!root.isConnected||!acl().isAdmin())return;
   const editable=!role||role.editable,admin=role?.editable===false;
   const original=new Set(role?.permisos||[]),grants=new Set(original);
   const sub=Object.fromEntries(Object.keys(data.submodulos).map(k=>[k,role?
      (role.submodulos?.[k]==null?null:{...role.submodulos[k]}):{ver:false,gestionar:false}]));
   const schema=buildTree(data,document.querySelector('#sidebar .nav'));
   const d=el('dialog','modal catalog-dialog crud-dialog hd-profile-dialog');dialog=d;
   const form=el('form','crud-shell hd-profile-form'),head=el('div','crud-heading'),copy=el('div','crud-heading-copy');
   const title=el('h2','',role?(editable?'Editar perfil':'Consultar perfil'):'Nuevo perfil');
   title.id='hd-profile-title';d.setAttribute('aria-labelledby',title.id);copy.append(title);
   let saving=false,dirty=false;
   const close=()=>{if(saving)return;if(dirty&&editable&&!window.confirm('¿Descartar cambios sin guardar?'))return;d.close();};
   const x=btn('Cerrar','ghost',close);head.append(copy,x);form.append(head);
   const fields=el('div','hd-profile-fields');
   ui().recordCode(fields,role?.id??null);
   function field(name,value,max,required=false){const l=el('label','field');const i=el('input');i.value=value||'';i.maxLength=max;i.required=required;i.disabled=!editable;i.addEventListener('input',()=>{dirty=true;});l.append(el('span','',name),i);fields.append(l);return i;}
   const name=field('Nombre del perfil',role?.nombre,80,true),desc=field('Descripción',role?.descripcion,240);
   name.minLength=2;form.append(fields);
   const tools=el('div','hd-profile-tree-tools'),find=el('input'),summary=el('span','catalog-footnote');
   find.type='search';find.placeholder='Buscar opciones o permisos…';find.setAttribute('aria-label','Buscar en el árbol');
   const tree=el('div','hd-profile-tree');tree.setAttribute('aria-label','Árbol de opciones y permisos');
   const labels=el('div','hd-profile-tree-header');labels.append(el('span','','Opción'),el('span','','Tipo / acceso'));
   tools.append(find,btn('Expandir todo','ghost',()=>{tree.querySelectorAll('details').forEach(n=>{n.open=true;});}),
      btn('Contraer todo','ghost',()=>{tree.querySelectorAll('details').forEach(n=>{n.open=false;});}),summary);
   form.append(tools,labels,tree);
   const note=el('p','catalog-footnote',admin?'Administrador protegido. Acceso implícito, no editable.':
     'Los permisos compartidos se modifican una sola vez. Las opciones sin permiso independiente no conceden acceso por sí mismas. Las guardas operativas siguen vigentes.');
   form.append(note);
   const msg=el('p','catalog-footnote');msg.setAttribute('role','alert');form.append(msg);
   const footer=el('div','crud-footer hd-profile-footer');footer.append(btn('Cerrar','ghost',close));
   if(editable){const save=el('button','button primary','Guardar');save.type='submit';footer.append(save);}
   form.append(footer);d.append(form);document.body.append(d);
   const bindings=[];
   function sync(){
    for(const b of bindings){const {input,kind,key,action,p}=b;
     if(kind==='permission'){input.checked=admin||grants.has(key);input.disabled=!editable||!p.editable;}
     else if(kind==='inherit'){input.checked=admin||sub[key]===null;input.disabled=!editable;}
     else{input.checked=admin||(sub[key]===null?grants.has(data.bases[key]):Boolean(sub[key]?.[action]));input.disabled=!editable||sub[key]===null;}
    }
    summary.textContent=admin?'Acceso administrador':grants.size+' permisos seleccionados';
   }
   function check(text,kind,key,action,p){
    const l=el('label','hd-profile-check'),input=el('input');input.type='checkbox';input.setAttribute('aria-label',text);
    l.append(input,el('span','',text));bindings.push({input,kind,key,action,p});
    input.addEventListener('change',()=>{
     dirty=true;
     if(kind==='permission'){
      if(input.checked)grants.add(key);else grants.delete(key);
      // Solo los catálogos tienen este contrato Ver/Gestionar implícito.
      if(key.startsWith('productos.catalogos.')){
       const sibling=key.replace(/\.(ver|gestionar)$/,action==='gestionar'?'.ver':'.gestionar');
       if(action==='gestionar'&&input.checked&&data.permisos.some(x=>x.codigo===sibling&&x.editable))grants.add(sibling);
       if(action==='ver'&&!input.checked)grants.delete(sibling);
      }
     }else if(kind==='inherit'){
      sub[key]=input.checked?null:{ver:false,gestionar:false};
     }else if(sub[key]!==null){
      sub[key][action]=input.checked;if(action==='gestionar'&&input.checked)sub[key].ver=true;
      if(action==='ver'&&!input.checked)sub[key].gestionar=false;
     }
     sync();
    });return l;
   }
   function hasMatch(n,q){return !q||norm(n.label+' '+n.note).includes(q)||[...n.children.values()].some(c=>hasMatch(c,q));}
   function render(n,depth,q,ancestorMatch=false){
    const match=ancestorMatch||!q||norm(n.label+' '+n.note).includes(q);
    if(!match&&!hasMatch(n,q))return null;
    const group=n.children.size>0,container=el(group?'details':'div','hd-profile-node');
    const row=el(group?'summary':'div','hd-profile-node-row'),label=el('span','hd-profile-node-name',n.label);
    const kind=n.kind==='permission'?(n.permission.editable?'Permiso':'Reservado'):n.kind==='sub'?'Submódulo':n.kind==='reserved'?'Reservado':group?(depth===0?'Módulo':'Grupo'):(depth===0?'Módulo':'Opción heredada');
    const type=el('span','hd-profile-kind',kind);
    if(n.kind==='permission'){
     const p=n.permission;label.replaceChildren(check(n.label,'permission',p.codigo,p.codigo.split('.').pop(),p));
     label.title=p.codigo;
    }
    row.append(label,type);container.append(row);
    if(n.sub){
     const rights=el('div','hd-profile-sub-rights');
     rights.append(check('Heredar','inherit',n.sub),check('Ver','sub',n.sub,'ver'),check('Gestionar','sub',n.sub,'gestionar'),el('small','',n.note));container.append(rights);
    }
    if(n.kind==='reserved'||(n.kind==='menu'&&!group))row.title=n.note;
    if(group){container.open=Boolean(q);const kids=el('div','hd-profile-children');
     for(const c of n.children.values()){const child=render(c,depth+1,q,match&&Boolean(q));if(child)kids.append(child);}container.append(kids);}
    return container;
   }
   function paintTree(){bindings.length=0;tree.replaceChildren();const q=norm(find.value.trim());
    for(const n of schema.children.values()){const child=render(n,0,q);if(child)tree.append(child);}
    if(!tree.children.length)tree.append(el('p','catalog-footnote','No hay opciones que coincidan.'));sync();
   }
   find.addEventListener('input',paintTree);paintTree();
   d.addEventListener('cancel',e=>{e.preventDefault();close();});d.addEventListener('close',()=>{dialog=null;d.remove();},{once:true});
   form.addEventListener('submit',async e=>{
    e.preventDefault();if(!editable||saving||!acl().isAdmin())return;
    saving=true;msg.textContent='Guardando…';const buttons=[...footer.querySelectorAll('button'),x];buttons.forEach(b=>b.disabled=true);
    try{
     const payload={nombre:name.value.trim(),descripcion:desc.value.trim()||null,
      permisos:data.permisos.filter(p=>p.editable&&grants.has(p.codigo)).map(p=>p.codigo),submodulos:sub};
     if(role)payload.revision=role.revision;
     const result=role?await api().updateProfileTree(role.id,payload):await api().createProfileTree(payload);
     if(!result.rol?.id)throw Error('Respuesta de guardado inválida');
     selected=result.rol.id;dirty=false;d.close();await load();
    }catch(error){msg.textContent=error.status===409?'El perfil cambió. Cierra el editor y actualiza el listado.':(error.message||'No fue posible guardar el perfil.');}
    finally{saving=false;buttons.forEach(b=>b.disabled=false);}
   });
   try{d.showModal();if(editable)name.focus();}catch(e){dialog=null;d.remove();show('No fue posible abrir el editor.',true);}
  }
  load();
 }
 window.RutaHDPerfiles=Object.freeze({mount});
})();
