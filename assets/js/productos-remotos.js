/* Ruta H&D2 — CRUD de productos en MySQL real.
 * No comparte ni migra registros desde la demostración local.
 * Las existencias se consultan, pero NO se modifican desde Productos.
 */
(() => {
  'use strict';
  const ATTRS = [
    ['rubroId','rubros','Rubro',null],
    ['departamentoId','departamentos','Departamento','rubroId'],
    ['familiaId','familias','Familia','departamentoId'],
    ['lineaId','lineas','Línea','familiaId'],
    ['marcaId','marcas','Marca',null],
    ['modeloId','modelos','Modelo','marcaId'],
    ['tipoUnidadId','tipos_unidad','Tipo de unidad',null],
    ['tipoEnvasadoId','tipos_envasado','Tipo de envasado',null],
    ['condicionTributariaId','condiciones_tributarias','Condición tributaria',null],
  ];
  const api = () => window.RutaHDApiCatalogos;
  const access = () => window.RutaHDAccesos;
  const el=(tag,cls,text)=>{
    const e=document.createElement(tag);
    if(cls)e.className=cls;
    if(text!==undefined)e.textContent=String(text);
    return e;
  };
  const add=(parent,...children)=>{children.forEach(c=>parent.appendChild(c));return parent;};
  const button=(label,onClick,cls='button ghost')=>{
    const b=el('button',cls,label);b.type='button';b.addEventListener('click',onClick);return b;
  };
  let root=null,selectedPage=1,query='',busy=false,cache={},result=null,notifier=null,filters={};
  let sort={key:'',direction:'asc'};
  let catalogoImpuestos=null,presentacionesConfigurables=false;
  const factorTexto=value=>String(value??'').replace(/(\.[0-9]*?)0+$/,'$1').replace(/\.$/,'');
  function impuestoTexto(t){
    const valor=t.valor_referencia==null?'':Number(t.valor_referencia).toLocaleString('es-CL',{maximumFractionDigits:6});
    if(t.calculo==='UTM_VARIABLE')return 'Base '+valor+' '+(t.unidad_referencia==='UTM_1000M3'?'UTM/1000 m³':'UTM/m³')+' · variable';
    if(t.calculo==='TOTAL_IVA')return 'Retención total IVA';
    if(t.calculo==='PORCENTAJE')return valor+'% · referencial';
    return 'Según documento';
  }
  const FILTER_MAP=Object.fromEntries(ATTRS.map(([field,catalog,label,depends])=>[
    field,{catalog,label,depends,column:field.replace(/Id$/,'').replace(/[A-Z]/g,x=>'_'+x.toLowerCase())+'_id'}
  ]));
  // El servidor utiliza estos nombres de columnas, no propiedades del frontend.
  const DB_FIELDS={
    rubroId:'rubro_id',departamentoId:'departamento_id',familiaId:'familia_id',
    lineaId:'linea_id',marcaId:'marca_id',modeloId:'modelo_id',
    tipoUnidadId:'tipo_unidad_id',tipoEnvasadoId:'tipo_envasado_id',
    condicionTributariaId:'condicion_tributaria_id'
  };
  const canManage=()=>Boolean(access()?.authenticated()&&access()?.has('productos.gestionar'));
  function message(text,error=false){
    if(!notifier)return;
    notifier.textContent=text;
    notifier.setAttribute('role',error?'alert':'status');
  }
  function errorMessage(e){
    if(e?.status===401){access()?.clear();api()?.signOut();return 'Sesión caducada. Inicia sesión nuevamente en Administración.';}
    if(e?.status===403)return 'Tu perfil no tiene permisos para esta operación.';
    if(e?.status===404)return 'Producto inexistente o recurso sin publicar.';
    if(e?.status===409)return 'Conflicto: SKU, código de barras o registro relacionado duplicado.';
    if(e?.status===500)return 'No fue posible guardar el producto. Comprueba los datos e inténtalo nuevamente.';
    if(e?.userMessage)return e.userMessage;
    if(e?.status===422)return 'Datos incompletos. Revisa el campo destacado o el margen mínimo en Precios.';
    if(e?.name==='AbortError')return 'El servidor agotó el tiempo de respuesta.';
    return 'No se pudo completar la operación. Intenta nuevamente.';
  }
  async function guarded(fn){
    if(busy){message('Terminando la consulta anterior. Intenta nuevamente.',true);return;}
    busy=true;
    try{await fn();}
    catch(e){message(errorMessage(e),true);}
    finally{busy=false;}
  }
  function mount(parent){
    root=el('section','surface-panel');
    root.id='productosReales';
    notifier=el('p','catalog-footnote','');
    notifier.id='productosRealesEstado';
    add(root,
      el('div','panel-heading',''),
      notifier
    );
    root.querySelector('.panel-heading').appendChild(
      add(el('div'),el('span','overline','CATÁLOGO COMERCIAL'),el('h2','','Productos y presentaciones'))
    );
    root.appendChild(el('p','catalog-footnote',
      ''));
    parent.replaceChildren(root);
    if(!canManage()){
      message('Inicia sesión en Administración con permiso productos.gestionar para consultar o modificar productos.',true);
      root.appendChild(button('Ir a Administración',()=>document.querySelector('[data-nav="administracion"].nav-link')?.click()));
      return;
    }
    filters={};sort={key:'',direction:'asc'};selectedPage=1;query='';
    const tools=el('div','workspace-actions normalized-toolbar');tools.style.flexWrap='wrap';
    tools.dataset.productAdvanced='true';
    const search=el('input');search.type='search';search.placeholder='Buscar SKU o nombre';search.setAttribute('aria-label','Buscar productos reales');
    search.maxLength=120;
    const searchBtn=button('Buscar',()=>guarded(async()=>{selectedPage=1;query=search.value.trim();await loadProducts();}),'button ghost');
    const create=button('Nuevo Producto',()=>guarded(()=>editProduct(null)),'button primary');
    const refresh=button('Actualizar',()=>guarded(loadProducts));
    const advanced=button('Búsqueda avanzada',()=>guarded(openAdvancedSearch),'button ghost advanced-filter-trigger');
    advanced.innerHTML=window.RutaHDListUI?.icon('filtros')+'<span>Búsqueda avanzada</span>';
    create.classList.add('hd-list-create-action');
    add(tools,search,searchBtn,advanced,refresh,create);
    root.appendChild(tools);
    result=el('div','catalog-table-scroll');
    result.id='productosRealesListado';
    root.appendChild(result);
    // El listado no depende de que todos los catálogos estén disponibles.
    // Cada catálogo se consulta solamente cuando se abre el editor.
    guarded(loadProducts);
  }
  async function loadCatalogs(){
    const names=[...ATTRS.map(([,catalog])=>catalog),'tipos_codigos_barras'];
    const outcome=await Promise.allSettled(names.map(name=>api().list(name)));
    const failed=[];
    outcome.forEach((entry,index)=>{
      const name=names[index];
      if(entry.status==='fulfilled'&&Array.isArray(entry.value?.items)){
        cache[name]=entry.value.items;
      }else{
        cache[name]=[];
        failed.push(name);
      }
    });
    if(failed.length){
      const error=new Error('No se pudieron cargar los catálogos '+failed.join(', ')+'. Revisa permisos o conectividad y vuelve a intentarlo.');
      error.catalogs=failed;
      throw error;
    }
  }
  async function openAdvancedSearch(){
    // La búsqueda nunca depende de tener todas las clasificaciones disponibles.
    const names=[...new Set([...ATTRS.map(([,cat])=>cat),'tipos_codigos_barras'])];
    const responses=await Promise.allSettled(names.map(name=>api().list(name)));
    const failed=[];
    responses.forEach((item,index)=>{
      const key=names[index];
      if(item.status==='fulfilled'&&Array.isArray(item.value?.items))cache[key]=item.value.items;
      else{cache[key]=[];failed.push(key);}
    });
    const fields=[
      {key:'sku',label:'SKU / Código',value:filters.sku||''},
      {key:'nombre',label:'Nombre',value:filters.nombre||''},
      {key:'descripcion',label:'Descripción',value:filters.descripcion||''},
    ];
    for(const [key,cat,label,depends] of ATTRS){
      const entries=cache[cat]||[];
      fields.push({
        key:DB_FIELDS[key],label,value:filters[DB_FIELDS[key]]||'',
        options:entries.map(item=>[String(item.id),item.nombre,
          item.parentId==null?'':String(item.parentId)]),
        ...(depends?{dependsOn:DB_FIELDS[depends]}:{})
      });
    }
    fields.push(
      {key:'activo',label:'Estado del producto',
        options:[['1','Activo'],['0','Inactivo']],value:filters.activo||''},
      {key:'codigo_barras',label:'Código de barras',value:filters.codigo_barras||''},
      {key:'tipo_codigo_barra_id',label:'Tipo de código de barras',
        options:(cache.tipos_codigos_barras||[]).map(item=>[String(item.id),item.nombre]),
        value:filters.tipo_codigo_barra_id||''},
      {key:'presentacion',label:'Nombre de presentación',value:filters.presentacion||''},
      {key:'precio_min',label:'Precio desde (CLP)',type:'number',min:'0',value:filters.precio_min||''},
      {key:'precio_max',label:'Precio hasta (CLP)',type:'number',min:'0',value:filters.precio_max||''},
      {key:'iva',label:'Tasa IVA (%)',type:'number',min:'0',value:filters.iva||''},
      {key:'unidades_min',label:'Unidades por envase desde',type:'number',min:'0',value:filters.unidades_min||''},
      {key:'unidades_max',label:'Unidades por envase hasta',type:'number',min:'0',value:filters.unidades_max||''},
      {key:'proveedor_id',label:'ID del proveedor asociado',type:'number',min:'1',step:'1',value:filters.proveedor_id||''}
    );
    const modal=window.RutaHDListUI?.advanced(fields,values=>{
      filters=Object.fromEntries(Object.entries(values).filter(([,value])=>value!==''));
      selectedPage=1;
      void guarded(loadProducts);
    },{
      title:'Búsqueda avanzada · Productos',
      hint:'Filtra el catálogo completo por jerarquía, marca, modelo, estado, presentación, precios y códigos de barras. Los criterios se combinan entre sí.',
      validate:values=>{
        for(const [min,max] of [['precio_min','precio_max'],['unidades_min','unidades_max']]){
          if(values[min]!==''&&values[max]!==''&&Number(values[min])>Number(values[max]))
            return {field:max,message:'El valor máximo debe ser igual o mayor que el mínimo.'};
        }
        return null;
      }
    });
    if(!modal)throw new Error('No está disponible el formulario de búsqueda avanzada');
    modal.classList.add('product-advanced-dialog');
    if(failed.length){
      const warning=el('p','hd-filter-warning',
        'Algunos catálogos no se pudieron consultar: '+failed.join(', ')+'. Puedes usar los filtros disponibles y reintentar después.');
      warning.setAttribute('role','status');
      modal.querySelector('.crud-fields')?.before(warning);
    }
  }
  function catalogErrorDialog(error){
    const dialog=el('dialog','modal catalog-dialog crud-dialog');
    const form=el('div','crud-shell');
    const heading=el('div','crud-heading');
    const label=el('div','crud-heading-copy');
    label.append(el('span','crud-kicker','RUTA H&D · CATÁLOGOS'),
      el('h2','','No se puede completar la carga del producto'),
      el('p','crud-intro','Completa las clasificaciones obligatorias para guardar el producto.'));
    const close=button('×',()=>dialog.close(),'crud-close');
    close.setAttribute('aria-label','Cerrar ventana');heading.append(label,close);
    const info=el('p','catalog-footnote',error?.message||'No se recibieron los catálogos necesarios.');
    info.setAttribute('role','alert');
    const actions=el('div','modal-footer crud-footer');
    actions.append(button('Cerrar',()=>dialog.close(),'button ghost'),
      button('Reintentar',()=>{dialog.close();void guarded(()=>editProduct(null));},'button primary'));
    form.append(heading,info,actions);dialog.append(form);document.body.append(dialog);
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.showModal();
  }
  function money(price){
    return new Intl.NumberFormat('es-CL',{style:'currency',currency:'CLP',maximumFractionDigits:2}).format(Number(price)||0);
  }
  // El costo promedio puede requerir fracciones de peso; conservar las 4
  // cifras decimales de DECIMAL(15,4) en vez de redondear como precio de venta.
  function averageMoney(value){
    return new Intl.NumberFormat('es-CL',{
      style:'currency',currency:'CLP',minimumFractionDigits:4,maximumFractionDigits:4
    }).format(Number(value)||0);
  }
  async function loadProducts(){
    if(!canManage())return;
    const data=await api().products(selectedPage,query,filters,sort);
    if(!Array.isArray(data?.data))throw new Error('Respuesta paginada inesperada');
    presentacionesConfigurables=data.presentacionesConfigurables===true;
    catalogoImpuestos=data.impuestosConfigurables===true&&Array.isArray(data.catalogoImpuestos)?data.catalogoImpuestos:null;
    result.replaceChildren();
    const advancedKeys=Object.keys(filters).filter(key=>filters[key]!==''&&filters[key]!=null);
    const serverFiltering=data.filtros_aplicados===true;
    if(advancedKeys.length){
      const note=el('p',serverFiltering?'hd-filter-active':'hd-filter-warning',
        serverFiltering?
          advancedKeys.length+' filtros avanzados aplicados a la base de productos.':
          'Algunos filtros se aplicarán solo a los resultados de la página actual.');
      note.setAttribute('role','status');result.appendChild(note);
    }
    let products=data.data;
    if(advancedKeys.length&&!serverFiltering){
      const match=(p,key,value)=>{
        if(key==='activo')return String(p.activo?'1':'0')===value;
        const mapped=Object.entries(DB_FIELDS).find(([,column])=>column===key);
        if(mapped)return String(p.clasificacion?.[mapped[0]]??'')===value;
        if(key==='sku'||key==='nombre'||key==='descripcion')return String(p[key]??'').toLowerCase().includes(value.toLowerCase());
        if(key==='proveedor_id')return String(p.proveedorId??'')===value;
        if(key==='presentacion')return String(p.presentacion?.nombre??'').toLowerCase().includes(value.toLowerCase());
        if(key==='precio_min')return Number(p.presentacion?.precioNeto)>=Number(value);
        if(key==='precio_max')return Number(p.presentacion?.precioNeto)<=Number(value);
        if(key==='iva')return Number(p.presentacion?.tasaIva)===Number(value);
        if(key==='unidades_min')return Number(p.presentacion?.unidadesPorEnvase)>=Number(value);
        if(key==='unidades_max')return Number(p.presentacion?.unidadesPorEnvase)<=Number(value);
        // Si el servidor no expone código de barras en el listado,
        // no inventar coincidencias de estos criterios.
        return false;
      };
      products=products.filter(p=>advancedKeys.every(key=>match(p,key,String(filters[key]))));
    }
    const table=el('table','catalog-table normalized-table product-index-table');
    const headers=[
      ['sku','SKU'],['nombre','Nombre'],['rubro','Rubro'],
      ['departamento','Depto.'],['familia','Familia'],['linea','Línea'],
      ['marca','Marca'],['modelo','Modelo'],['precios','Precios por lista'],
      ['codigos','Códigos de barras'],['activo','Estado']
    ];
    const head=el('tr');
    for(const [key,label] of headers){
      const th=el('th','product-sort-heading');
      const trigger=button(label+' '+(sort.key===key?(sort.direction==='asc'?'↑':'↓'):'↕'),()=>{
        sort={key,direction:sort.key===key&&sort.direction==='asc'?'desc':'asc'};
        selectedPage=1;void guarded(loadProducts);
      },'product-sort-button');
      trigger.setAttribute('aria-label','Ordenar '+label+' '+(
        sort.key===key&&sort.direction==='asc'?'descendente':'ascendente'));
      trigger.title='Ordenar por '+label;
      th.setAttribute('aria-sort',sort.key===key?
        (sort.direction==='asc'?'ascending':'descending'):'none');
      th.append(trigger);head.append(th);
    }
    if(catalogoImpuestos!==null)head.append(el('th','','Impuestos adicionales'));
    head.append(el('th','table-actions-head','Acciones'));
    table.append(add(el('thead'),head));
    const body=el('tbody');
    const captionFor=(prod,key)=>{
      const label=prod.clasificacionNombres?.[key];
      if(label)return label;
      const cat=ATTRS.find(a=>a[0]===key)?.[1];
      const id=prod.clasificacion?.[key];
      return (cache[cat]||[]).find(x=>String(x.id)===String(id))?.nombre||'—';
    };
    const badge=(label,value,kind)=>{
      const wrapper=el('span','product-data-pill product-data-pill-'+kind);
      wrapper.append(el('strong','',label),el('span','',value));
      return wrapper;
    };
    const indexedAction=(label,handler,kind,danger=false)=>{
      const tools=window.RutaHDListUI;
      return tools?.action?tools.action(label,handler,{kind,danger}):
        button(label,handler,'catalog-small-button');
    };
    products.forEach(prod=>{
      const row=el('tr','product-index-row');
      row.append(el('td','product-sku-cell',prod.sku||'—'),
        el('td','product-name-cell',prod.nombre));
      ['rubroId','departamentoId','familiaId','lineaId','marcaId','modeloId']
        .forEach(key=>row.append(el('td','product-classification-cell',captionFor(prod,key))));
      const priceCell=el('td','product-badges-cell'),priceItems=prod.precios||[];
      if(priceItems.length){
        priceItems.forEach(price=>priceCell.append(badge(
          price.listaNombre||'Lista',
          money(price.precioVenta),'price')));
      }else if(prod.presentacion){
        priceCell.append(badge('BASE',money(prod.presentacion.precioNeto),'price'));
      }else priceCell.append(el('span','product-empty-label','Sin precios'));
      row.append(priceCell);
      const codeCell=el('td','product-badges-cell');
      const items=prod.codigosVenta||[];
      if(items.length)items.forEach(item=>codeCell.append(badge(
        item.tipoNombre||item.tipo_nombre||item.tipoCodigo||'Código',
        item.codigoBarras||item.codigo_barras||'—','barcode')));
      else if(prod.presentacion?.codigoBarras)codeCell.append(badge(
        'Código',prod.presentacion.codigoBarras,'barcode'));
      else codeCell.append(el('span','product-empty-label','Sin códigos'));
      row.append(codeCell);
      const stateCell=el('td','product-status-cell');
      const toggle=window.RutaHDListUI?.statusSwitch(prod.nombre,prod.activo,
        async active=>{await api().updateProduct(prod.id,{activo:active});await loadProducts();});
      stateCell.append(toggle||el('span','',prod.activo?'Activo':'Inactivo'));
      row.append(stateCell);
       if(presentacionesConfigurables){
         const names=(prod.presentacionesComerciales||[]).filter(p=>p.activo).map(p=>p.nombre+' × '+factorTexto(p.factor));
         if(names.length)row.children[1].append(el('small','product-empty-label',names.join(' · ')));
       }
       if(catalogoImpuestos!==null){
         const taxCell=el('td','product-badges-cell');
         (prod.impuestos||[]).forEach(t=>taxCell.append(badge(t.nombre,impuestoTexto(t)+(Number(t.activo)===0?' · inactivo':''),'price')));
         if(!taxCell.children.length)taxCell.append(el('span','product-empty-label','Sin adicionales'));
         row.append(taxCell);
       }
      const actions=el('td','catalog-actions product-index-actions');
      const view=indexedAction('Ver',()=>guarded(()=>detailProduct(prod.id)),'ver');
      view.dataset.tip='Consultar ficha de '+prod.nombre;
      actions.append(view);
      const edit=indexedAction('Editar',()=>guarded(()=>editProduct(prod.id)),'editar');
      edit.dataset.tip='Modificar '+prod.nombre;
      actions.append(edit);
      const barcodes=indexedAction('Códigos de barras',()=>guarded(()=>editProduct(prod.id,true)),'barras');
      barcodes.dataset.tip='Gestionar códigos de barras de '+prod.nombre;
      actions.append(barcodes);
      const photos=indexedAction('Fotos',()=>{
        window.RutaHDGaleriaProductos?.open({
          id:prod.id,sku:prod.sku,nombre:prod.nombre
        });
      },'fotos');
      photos.dataset.photoAction=String(prod.id);
      photos.setAttribute('aria-label','Fotos de '+prod.nombre);
      photos.dataset.tip='Abrir galería de fotografías de '+prod.nombre;
      actions.append(photos);

      row.append(actions);body.append(row);
    });
    table.append(body);
    if(!products.length)result.append(el('p','catalog-footnote',
      advancedKeys.length?'No hay productos con los filtros seleccionados.':
      'No hay productos registrados. Puedes crear el primero con «Nuevo Producto».'));
    else result.append(table);
    const footer=el('nav','list-pagination');
    window.RutaHDListUI?.renderPager(footer,{
      page:selectedPage,pages:Number(data.last_page||1),total:Number(data.total||0),
      label:'productos'+(advancedKeys.length&&!serverFiltering?' (total sin filtrar)':''),
      onPage:n=>guarded(async()=>{selectedPage=n;await loadProducts();})
    });
    result.appendChild(footer);
    message('');
  }
  function stockQuantity(v){
    if(v===null||v===undefined)return '—';
    const m=String(v).match(/^(-?)(\d+)(?:\.(\d+))?$/);
    if(!m)return String(v);
    const decimals=(m[3]||'').replace(/0+$/,'');
    return m[1]+m[2].replace(/\B(?=(\d{3})+(?!\d))/g,'.')+(decimals?','+decimals:'');
  }
  function warehouseStock(producto,editor=false){
    const section=el('section',editor?'product-editor-wide hd98-stock':'product-detail-section product-detail-wide hd98-stock');
    section.append(el('h3','','Existencias por bodega'));
    const data=producto.existencias;
    if(!data||!Array.isArray(data.bodegas)||!data.totales){
      section.append(el('p','product-detail-empty','No se pudo obtener el desglose de inventario. No se debe interpretar como stock cero.'));
      return section;
    }
    const fields=[['disponible','Disponible'],['transito','En tránsito'],['comprometido','Comprometido'],['cantidad_fisica','Existencia física']];
    const table=el('table','product-detail-table hd98-stock-table'),head=el('thead'),hr=el('tr'),body=el('tbody'),foot=el('tfoot'),fr=el('tr');
    for(const label of ['Bodega',...fields.map(x=>x[1])]){const th=el('th','',label);th.scope='col';hr.append(th);}
    head.append(hr);
    for(const stock of data.bodegas){
      const row=el('tr'),name=el('td','',stock.bodega);
      if(!stock.activo)name.append(el('span','hd98-inactive','Inactiva'));
      row.append(name);
      for(const [key] of fields)row.append(el('td','hd98-quantity hd98-'+key,stockQuantity(stock[key])));
      body.append(row);
    }
    if(!data.bodegas.length){const tr=el('tr'),td=el('td','','No hay bodegas registradas para consultar.');td.colSpan=5;tr.append(td);body.append(tr);}
    const total=el('th','','Total general');total.scope='row';fr.append(total);
    for(const [key] of fields)fr.append(el('td','hd98-quantity hd98-'+key,stockQuantity(data.totales[key])));
    foot.append(fr);table.append(head,body,foot);
    const scroll=el('div','product-detail-table-scroll');scroll.append(table);section.append(scroll);
    section.append(el('p','hd98-stock-note','Solo lectura · Disponible para venta; tránsito pendiente de consolidación; comprometido reservado. Existencia física incluye estos tres saldos.'));
    if(producto.stock!=null&&Number(producto.stock)!==0)section.append(el('p','hd98-stock-note hd98-stock-legacy','Inventario anterior de la presentación principal: '+stockQuantity(producto.stock)+'. Se informa por separado y no se suma al stock operativo.'));
    return section;
  }
  async function detailProduct(id){
    const producto=await api().getProduct(id);
    // Compatibilidad con API anterior: el listado tiene nombres pero GET individual
    // puede traer solo IDs. Resolverlos con catálogos para no mostrar falsamente
    // "Sin clasificar" cuando la categoría está realmente asignada.
    const requested=[...new Set(ATTRS.filter(([field,cat])=>
      producto.clasificacion?.[field]!=null &&
      !producto.clasificacionNombres?.[field] &&
      !(cache[cat]||[]).some(x=>String(x.id)===String(producto.clasificacion[field]))
    ).map(([,catalog])=>catalog))];
    if(requested.length){
      await Promise.allSettled(requested.map(async catalog=>{
        const data=await api().list(catalog);
        if(Array.isArray(data?.items))cache[catalog]=data.items;
      }));
    }
    const modal=el('dialog','modal catalog-dialog crud-dialog product-detail-dialog');
    modal.setAttribute('aria-label','Ficha de consulta del producto '+producto.nombre);
    const shell=el('div','product-detail-shell');
    const header=el('header','product-detail-header');
    const heading=el('div','product-detail-heading');
    heading.append(el('span','overline','RUTA H&D · FICHA DE CONSULTA'),
      el('h2','',producto.nombre||'Producto sin nombre'));
    const identity=el('div','product-detail-identifiers');
    identity.append(el('span','product-detail-sku',producto.sku||'SKU no informado'),
      el('span','product-detail-status '+(producto.activo?'is-active':'is-inactive'),
        producto.activo?'Activo':'Inactivo'));
    heading.append(identity);
    const closeTop=button('×',()=>modal.close(),'crud-close');
    closeTop.setAttribute('aria-label','Cerrar ventana de consulta');
    header.append(heading,closeTop);shell.append(header);
    const content=el('div','product-detail-content');
    const info=el('section','product-detail-section');
    info.append(el('h3','','Información comercial'));
    const summary=el('dl','product-detail-fields');
    const item=(target,label,value)=>{
      const field=el('div','product-detail-field');
      field.append(el('dt','',label),el('dd','',value===null||value===undefined||value===''?'—':value));
      target.append(field);
    };
    item(summary,'Descripción',producto.descripcion||'Sin descripción');
    item(summary,'Presentación',producto.presentacion?.nombre||'Sin presentación');
    item(summary,'Unidades por envase',producto.presentacion?.unidadesPorEnvase??'—');
    item(summary,'Tipo de impuesto',Number(producto.presentacion?.tasaIva)===0?'Exento':'Afecto');
    item(summary,'IVA',producto.presentacion?.tasaIva!=null?producto.presentacion.tasaIva+' %':'—');
    item(summary,'Existencia física total',stockQuantity(producto.existencias?.totales?.cantidad_fisica));
    info.append(summary);content.append(info);
    if(producto.presentacionesConfigurables===true){
      const section=el('section','product-detail-section');section.append(el('h3','','Presentaciones comerciales'));
      const list=el('dl','product-detail-fields');
      for(const p of producto.presentacionesComerciales||[])item(list,p.nombre,factorTexto(p.factor)+' unidades base'+(Number(p.id)===Number(producto.presentacion?.id)?' · Principal':'')+(!p.activo?' · Inactiva':''));
      if(!list.children.length)section.append(el('p','product-detail-empty','Sin presentaciones.'));else section.append(list);
      content.append(section);
    }
    if(producto.impuestosConfigurables===true){
      const section=el('section','product-detail-section');section.append(el('h3','','Impuestos adicionales y regímenes'));
      const taxes=el('dl','product-detail-fields');
      for(const tax of producto.impuestos||[])item(taxes,'SII '+tax.codigo_sii+' · '+tax.nombre,impuestoTexto(tax)+(Number(tax.activo)===0?' · inactivo':''));
      if(!taxes.children.length)section.append(el('p','product-detail-empty','Sin impuestos adicionales asignados.'));
      else section.append(taxes);
      content.append(section);
    }
    const classification=el('section','product-detail-section');
    classification.append(el('h3','','Clasificación del producto'));
    const taxonomy=el('dl','product-detail-taxonomy');
    for(const [field,catalog,label] of ATTRS){
      const categoryId=producto.clasificacion?.[field];
      const selected=(cache[catalog]||[]).find(x=>String(x.id)===String(categoryId));
      const labelValue=categoryId===null||categoryId===undefined
        ? 'Sin clasificar'
        : (producto.clasificacionNombres?.[field]||selected?.nombre||
           'Asignado · ID '+String(categoryId));
      item(taxonomy,label,labelValue);
    }
    classification.append(taxonomy);content.append(classification,warehouseStock(producto));
    const pricesSection=el('section','product-detail-section product-detail-wide');
    pricesSection.append(el('h3','','Precios por lista'));
    const cost=Number(producto.costoNeto||0);
    const priceIntro=el('div','product-detail-price-summary');
    priceIntro.append(el('span','','Costo neto: '+money(cost)),
      el('span','product-detail-average-cost','Costo promedio ponderado: '+
        (producto.costoPromedioPonderado==null?'—':averageMoney(producto.costoPromedioPonderado))),
      el('span','','Stock mínimo: '+(producto.stockMinimo??'—')),
      el('span','','Margen mínimo línea: '+Number(producto.minimoMargenPrecioVenta||0).toFixed(2)+' %'));
    pricesSection.append(priceIntro);
    const prices=Array.isArray(producto.precios)?producto.precios:[];
    if(prices.length){
      const table=el('table','product-detail-table');
      const head=el('thead'),tr=el('tr');
      ['Lista','Estado','Costo neto','Margen','Precio'].forEach(x=>tr.append(el('th','',x)));
      head.append(tr);table.append(head);
      const body=el('tbody');
      prices.forEach(price=>{
        const row=el('tr');
        const name=el('td');
        name.append(el('strong','',price.listaNombre||'Lista de precio'));
        if(price.esBase)name.append(el('span','product-detail-base','Base'));
        row.append(name);
        row.append(el('td','',price.activo===false?'Inactiva':'Activa'),
          el('td','',money(price.costo??cost)),
          el('td','',price.margenPorcentaje==null?'Sin cálculo':Number(price.margenPorcentaje).toFixed(2)+' %'));
        const amount=el('td');
        amount.append(el('span','product-detail-amount',money(price.precioVenta)));
        row.append(amount);body.append(row);
      });
      table.append(body);
      const scroll=el('div','product-detail-table-scroll');scroll.append(table);pricesSection.append(scroll);
    }else if(producto.presentacion){
      const notice=el('p','product-detail-empty','Precio general de presentación: '+money(producto.presentacion.precioNeto)+
        '. No hay listas de precios detalladas registradas.');
      pricesSection.append(notice);
    }else pricesSection.append(el('p','product-detail-empty','No hay precios por lista registrados.'));
    content.append(pricesSection);
    const codesSection=el('section','product-detail-section product-detail-wide');
    codesSection.append(el('h3','','Códigos de barras de venta'));
    const codes=Array.isArray(producto.codigosVenta)?producto.codigosVenta:[];
    if(codes.length){
      const table=el('table','product-detail-table product-detail-barcodes'),head=el('thead'),tr=el('tr');
      ['Tipo','Código de barras','Unidades por código','Estado'].forEach(x=>tr.append(el('th','',x)));
      head.append(tr);table.append(head);
      const body=el('tbody');
      codes.forEach(code=>{
        const type=(cache.tipos_codigos_barras||[]).find(x=>Number(x.id)===Number(code.tipoCodigoBarraId));
        const row=el('tr');
        row.append(el('td','',code.tipoNombre||type?.nombre||'Tipo '+String(code.tipoCodigoBarraId||'—')));
        const cell=el('td');
        cell.append(el('code','product-detail-barcode',code.codigoBarras||'—'));
        row.append(cell,el('td','',code.unidadesPorCodigo??'1'),
          el('td','',code.activo===false?'Inactivo':'Activo'));
        body.append(row);
      });
      table.append(body);
      const scroll=el('div','product-detail-table-scroll');scroll.append(table);codesSection.append(scroll);
    }else if(producto.presentacion?.codigoBarras){
      codesSection.append(el('p','product-detail-empty',
        'Código de barras de presentación: '+producto.presentacion.codigoBarras));
    }else codesSection.append(el('p','product-detail-empty','No hay códigos de barras registrados.'));
    content.append(codesSection);
    shell.append(content);
    const footer=el('footer','product-detail-footer');
    footer.append(el('span','product-detail-readonly','Solo consulta · No modifica inventario ni precios'),
      button('Cerrar ficha',()=>modal.close(),'button primary'));
    shell.append(footer);modal.append(shell);
    document.body.append(modal);
    modal.addEventListener('close',()=>modal.remove(),{once:true});
    modal.showModal();
  }
  function selectField(label,options,parent,init){
    const wrapper=el('label','field'),labelText=el('span','',label);
    const field=el('select');field.required=true;
    const empty=el('option','','Seleccionar...');empty.value='';field.appendChild(empty);
    options.forEach(item=>{
      const opt=el('option','',item.nombre);opt.value=String(item.id);field.appendChild(opt);
    });
    field.value=init==null?'':String(init);
    add(wrapper,labelText,field);parent.appendChild(wrapper);return field;
  }
  function inputField(label,type,parent,value,options={}){
    const wrapper=el('label','field');wrapper.appendChild(el('span','',label));
    const field=el(type==='textarea'?'textarea':'input');
    if(type!=='textarea')field.type=type;
    field.value=value??'';
    if(options.required)field.required=true;
    if(options.min!==undefined)field.min=String(options.min);
    if(options.max!==undefined)field.max=String(options.max);
    if(options.step!==undefined)field.step=String(options.step);
    if(options.maxLength)field.maxLength=options.maxLength;
    wrapper.appendChild(field);parent.appendChild(wrapper);return field;
  }
  async function editProduct(id,focusBarcodes=false){
    if(!canManage())throw Error('No autorizado');
    try{await loadCatalogs();}
    catch(error){catalogErrorDialog(error);return;}
    const producto=id?await api().getProduct(id):null;
    // Tarifario del servidor: la Lista Base es obligatoria para todo producto.
    let priceLists=[],compatibility=false;
    try{
      const listReply=await api().priceLists();
      priceLists=Array.isArray(listReply?.data)?listReply.data:[];
    }catch(error){
      // Backend anterior al módulo de listas: conservar el CRUD heredado,
      // sin inventar IDs ni enviar vínculos FK inexistentes.
      if(error?.status!==404)throw error;
      compatibility=true;
      priceLists=[{id:null,codigo:'BASE',nombre:'LISTA BASE',es_base:true,activo:true}];
    }
    const baseList=priceLists.find(item=>item.es_base);
    if(!baseList)throw new Error('No existe una LISTA BASE activa. Verifica el DDL24.');
    const modal=el('dialog','modal catalog-dialog product-editor-dialog crud-product-dialog');
    const form=el('form','form-grid product-editor-form');
    // Gestionar el submit incluso con un campo inválido: mostrar error visible,
    // no bloquear silenciosamente el botón con la validación nativa.
    form.noValidate=true;
    modal.appendChild(form);
    const heading=el('div','product-editor-heading');
    heading.append(el('span','overline','RUTA H&D · CATÁLOGO DE PRODUCTOS'),
      el('h2','',producto?'Editar producto':'Nuevo producto'),
      el('p','','Clasifica el artículo por jerarquía, registra su presentación y añade los códigos de venta para cada unidad logística.'));
    const close=button('×',()=>modal.close(),'crud-close');close.setAttribute('aria-label','Cerrar ventana');
    heading.append(close);form.appendChild(heading);
    form.appendChild(el('h3','product-editor-section','Información del producto'));
    window.RutaHDListUI?.recordCode(form,producto?.id??null,{className:'product-editor-wide'});
    const sku=inputField('SKU del producto','text',form,producto?.sku,{required:true,maxLength:80});
    const nombre=inputField('Nombre del producto','text',form,producto?.nombre,{required:true,maxLength:190});
    const descripcion=inputField('Descripción','textarea',form,producto?.descripcion,{maxLength:10000});
    descripcion.parentElement.classList.add('product-editor-wide');
    const activo=el('input');activo.type='checkbox';activo.checked=producto?.activo!==false;
    const activeLabel=el('label','product-active-toggle');add(activeLabel,activo,el('span','','Producto activo'));form.appendChild(activeLabel);
    form.appendChild(el('h3','product-editor-section','Clasificación comercial'));
    const controls={};
    ATTRS.forEach(([field,,label])=>controls[field]=selectField(label,[],form,null));
    const initial=producto?.clasificacion||{};
    const redraw=()=>{
      ATTRS.forEach(([field,catalog,,depends])=>{
        const select=controls[field],selected=select.value;
        const parent=depends?controls[depends].value:null;
        const valid=(cache[catalog]||[]).filter(x=>x.activo && (!depends||String(x.parentId)===String(parent)));
        const current=(cache[catalog]||[]).find(x=>String(x.id)===selected);
        if(current&&!valid.some(x=>String(x.id)===selected))valid.push(current);
        select.replaceChildren();
        const empty=el('option','','Seleccionar...');empty.value='';select.appendChild(empty);
        valid.forEach(x=>{const option=el('option','',x.nombre);option.value=String(x.id);select.appendChild(option);});
        select.value=valid.some(x=>String(x.id)===selected)?selected:'';
        select.disabled=Boolean(depends&&!parent);
      });
    };
    // Inicializar padres ANTES de hijos. Redibujar en cada nivel impide
    // que la renovación de opciones borre silenciosamente una clasificación.
    redraw();
    ATTRS.forEach(([field,catalog,,depends])=>{
      const desired=initial[field],original=(cache[catalog]||[])
        .find(x=>String(x.id)===String(desired));
      if(!original)return;
      if(depends && String(original.parentId)!==String(controls[depends].value))return;
      const current=controls[field];
      if(![...current.options].some(option=>option.value===String(desired))){
        const option=el('option','',original.nombre);
        option.value=String(original.id);current.append(option);
      }
      current.value=String(desired);
      redraw();
    });
    ATTRS.forEach(([field])=>controls[field].addEventListener('change',()=>{
      const clearChildren=k=>ATTRS.filter(x=>x[3]===k).forEach(([child])=>{
        controls[child].value='';clearChildren(child);
      });
      clearChildren(field);redraw();
    }));
    form.appendChild(el('h3','product-editor-section','Datos de envase y costo'));
    const costFields=el('div','product-cost-fields product-editor-wide');
    const units=inputField('Unidades por envase','number',costFields,
      producto?.presentacion?.unidadesPorEnvase??'1',{required:true,min:0.001,step:0.001});
    const cost=inputField('Costo neto (CLP)','number',costFields,producto?.costoNeto??'0',
      {required:true,min:0,step:0.0001});
    cost.id='productoCostoNeto';
    const stockMinimo=inputField('Stock mínimo','number',costFields,producto?.stockMinimo??'0',{required:true,min:0,max:99999999999.9999,step:0.0001});
    stockMinimo.id='productoStockMinimo';
    const average=inputField('Costo promedio ponderado (CLP)','number',costFields,
      producto ? (producto.costoPromedioPonderado??'') : '0.0000',
      {min:0,step:0.0001});
    average.id='productoCostoPromedioPonderado';
    average.readOnly=true;
    average.setAttribute('aria-readonly','true');
    average.classList.add('price-readonly','product-average-cost-readonly');
    average.placeholder='Sin información';
    average.title='Valor de solo lectura. Se calculará automáticamente al registrar recepciones.';
    const averageNote=el('small','product-average-cost-hint',
      'Solo lectura · Se actualizará con las recepciones de mercadería.');
    average.parentElement.append(averageNote);
    form.append(costFields);
    const administrarPresentaciones=producto?producto.presentacionesConfigurables===true:presentacionesConfigurables;
    const filasPresentacion=[];
    if(administrarPresentaciones){
      if(producto){units.readOnly=true;units.title='Factor de presentación principal protegido.';}
      form.append(el('h3','product-editor-section','Presentaciones comerciales'));
      const panel=el('div','product-editor-wide');
      panel.append(el('p','catalog-footnote','Agrega cajas, packs u otras presentaciones. Los nombres y factores guardados se conservan; si cambian, crea otra presentación. La unidad principal se protege.'));
      const rows=el('div','product-cost-fields');
      const addPresentation=(p={})=>{
        const card=el('div','field product-editor-wide');const fields=el('div','product-cost-fields');
        const name=inputField('Presentación','text',fields,p.nombre||'',{required:true,maxLength:150});
        const factor=inputField('Unidades base','number',fields,factorTexto(p.factor||'1'),{required:true,min:0.001,max:999999999999.999,step:0.001});
        const checked=el('input');checked.type='checkbox';checked.checked=p.activo!==false;
        const wrap=el('label','product-active-toggle');wrap.append(checked,el('span','','Activa'));
        if(p.id){name.readOnly=true;factor.readOnly=true;}
        const row={id:p.id,name,factor,checked,card};filasPresentacion.push(row);
        card.append(fields,wrap);if(!p.id)card.append(button('Quitar',()=>card.remove(),'button ghost'));
        rows.append(card);
      };
      (producto?.presentacionesComerciales||[]).filter(p=>Number(p.id)!==Number(producto?.presentacion?.id)).forEach(addPresentation);
      const addButton=button('Nueva presentación',()=>addPresentation(),'button ghost');
      const inactiveNote=el('p','catalog-footnote','Activa el producto para editar sus presentaciones. Si lo desactivas, se conservarán las presentaciones previamente guardadas.');
      const updateAvailability=()=>{rows.querySelectorAll('input,button').forEach(c=>c.disabled=!activo.checked);addButton.disabled=!activo.checked;inactiveNote.hidden=activo.checked;};
      activo.addEventListener('change',updateAvailability);panel.append(inactiveNote,rows,addButton);form.append(panel);updateAvailability();
    }
    const taxesCatalog=producto? (producto.impuestosConfigurables===true&&Array.isArray(producto.catalogoImpuestos)?producto.catalogoImpuestos:null):catalogoImpuestos;
    const taxesSelected=new Set((producto?.impuestos||[]).map(t=>String(t.id)));
    if(taxesCatalog!==null){
      form.append(el('h3','product-editor-section','Impuestos adicionales y regímenes'));
      const taxBox=el('div','product-editor-wide');
      taxBox.append(el('p','catalog-footnote','Asigna conceptos aplicables al producto. No cambian el IVA, precios ni costos automáticamente.'));
      const searchTax=el('input');searchTax.type='search';searchTax.placeholder='Buscar impuesto o código SII';searchTax.setAttribute('aria-label','Buscar impuesto');
      const taxList=el('div','product-cost-fields');taxList.style.maxHeight='240px';taxList.style.overflowY='auto';
      const catalog=taxesCatalog.filter(t=>Number(t.asignable_producto)===1);
      for(const old of producto?.impuestos||[])if(!catalog.some(t=>String(t.id)===String(old.id)))catalog.push(old);
      const renderTaxes=()=>{
        taxList.replaceChildren();const q=searchTax.value.trim().toLocaleLowerCase('es-CL');
        for(const tax of catalog){
          if(q&&!String(tax.codigo_sii+' '+tax.nombre).toLocaleLowerCase('es-CL').includes(q))continue;
          const label=el('label','field');const check=el('input');check.type='checkbox';check.checked=taxesSelected.has(String(tax.id));
          check.addEventListener('change',()=>{
            if(check.checked){
              if(tax.grupo_excluyente)for(const other of catalog)if(other.grupo_excluyente===tax.grupo_excluyente)taxesSelected.delete(String(other.id));
              taxesSelected.add(String(tax.id));
            }else taxesSelected.delete(String(tax.id));
            renderTaxes();
          });
          const text=el('span','','SII '+tax.codigo_sii+' · '+tax.nombre+' · '+impuestoTexto(tax));
          label.title=tax.observacion||'';label.append(check,text);taxList.append(label);
        }
      };
      searchTax.addEventListener('input',renderTaxes);taxBox.append(searchTax,taxList);form.append(taxBox);renderTaxes();
    }
    form.appendChild(el('h3','product-editor-section','Precios'));
    if(compatibility)form.appendChild(el('p','hd-filter-warning product-editor-wide',
      'Las listas de precios aún no están disponibles. Puedes continuar con el precio general de presentación.'));
    form.appendChild(el('p','catalog-footnote product-editor-wide',
      'La Lista Base es obligatoria. El precio y el margen se calculan desde el costo. Sin costo se conserva el precio y el margen queda sin cálculo. El IVA depende de la condición tributaria.'));
    const minimum=inputField('Mínimo margen precio venta de la línea (%)','number',form,
      producto?.minimoMargenPrecioVenta??'0',{step:0.0001,min:0});
    minimum.readOnly=true;minimum.classList.add('price-readonly');
    const updateMinimum=()=>{
      const linea=(cache.lineas||[]).find(x=>String(x.id)===String(controls.lineaId.value));
      minimum.value=String(linea?.minimoMargenPrecioVenta??producto?.minimoMargenPrecioVenta??0);
    };
    controls.lineaId.addEventListener('change',updateMinimum);
    updateMinimum();

    const priceArea=el('div','price-list-editor product-editor-wide');
    const priceTable=el('table','catalog-table product-price-table');
    const phead=el('thead'),prHead=el('tr');
    ['Lista de precio','Activo','Costo neto','Margen %','Precio','Acción'].forEach(label=>
      prHead.appendChild(el('th','',label)));
    phead.appendChild(prHead);priceTable.appendChild(phead);
    const priceBody=el('tbody');priceTable.appendChild(priceBody);
    const prices=[];
    const amount=value=>Number.isFinite(Number(value))?Number(value).toFixed(4):'0.0000';
    const compute=(entry,origin)=>{
      const costo=Number(cost.value||0),price=Number(entry.price.value||0);
      // Un costo desconocido no significa que el precio histórico sea cero.
      // Mantener el precio y representar el margen como indeterminado (NULL).
      if(costo<=0){
        entry.margin.value='';
        entry.margin.disabled=true;
        entry.margin.title='Sin costo neto: se conserva el precio, sin calcular margen.';
        entry.last='precio';
      }else{
        entry.margin.disabled=false;
        entry.margin.title='Margen porcentual calculado sobre el costo neto.';
        if(origin==='margen'&&entry.margin.value!==''){
          const margin=Number(entry.margin.value);
          entry.price.value=amount(costo*(1+margin/100));
        }else{
          const derivado=((price-costo)/costo)*100;
          entry.margin.value=amount(Math.max(0,derivado));
          entry.last='precio';
        }
      }
      const margen=entry.margin.value===''?null:Number(entry.margin.value);
      const active=entry.active.checked;
      const actualPrice=Number(entry.price.value||0),minimumMargin=Number(minimum.value||0);
      const invalid=active&&costo>0&&(
        !Number.isFinite(actualPrice)||
        actualPrice+0.0001<costo*(1+minimumMargin/100)||
        margen===null||!Number.isFinite(margen)||margen<minimumMargin
      );
      entry.row.classList.toggle('price-margin-invalid',invalid);
      entry.error.hidden=!invalid;
      entry.error.textContent=invalid?
        'El margen debe ser al menos '+Number(minimum.value).toFixed(2)+' % para esta línea.':'';
    };
    function addPrice(list,data={},fresh=true){
      if(prices.some(item=>String(item.list.id)===String(list.id)))return;
      const row=el('tr','product-price-row');
      const label=el('td','',list.nombre+(list.es_base?' · Base':''));row.appendChild(label);
      const state=el('input');state.type='checkbox';state.checked=data.activo!==false;
      if(list.es_base){state.checked=true;state.disabled=true;}
      const stateCell=el('td');stateCell.append(state);row.appendChild(stateCell);
      const costDisplay=el('input');costDisplay.type='number';costDisplay.readOnly=true;
      costDisplay.className='price-readonly';costDisplay.value=cost.value||'0';
      const costCell=el('td');costCell.append(costDisplay);row.appendChild(costCell);
      const margin=el('input');margin.type='number';margin.min='0';margin.step='0.0001';
      const suppliedPrice=data.precioVenta;
      const historical=list.es_base?producto?.presentacion?.precioNeto:null;
      const initialPrice=suppliedPrice??historical??'0';
      const initialMargin=data.margenPorcentaje;
      const isNewRow=!producto||fresh||(suppliedPrice==null&&historical==null);
      // La Línea define el margen inicial. Nunca derivar -100% desde un precio nuevo de 0.
      margin.value=isNewRow?String(Number(minimum.value||0)):
        (initialMargin==null?'':String(Math.max(0,Number(initialMargin))));
      margin.placeholder='0.00';
      margin.setAttribute('aria-label','Margen porcentual '+list.nombre);
      const marginCell=el('td');marginCell.append(margin);row.appendChild(marginCell);
      const price=el('input');price.type='number';price.min='0';price.step='0.0001';price.required=true;
      price.value=String(initialPrice);price.setAttribute('aria-label','Precio de venta '+list.nombre);
      const priceCell=el('td');priceCell.append(price);row.appendChild(priceCell);
      const actionCell=el('td');
      const error=el('small','price-margin-warning','');error.hidden=true;
      const entry={list,row,active:state,costDisplay,margin,price,error,
        last:isNewRow?'margen':'precio'};
      if(!list.es_base){
        const remove=button('Quitar',()=>{
          if(fresh){row.remove();entry.errorRow.remove();prices.splice(prices.indexOf(entry),1);refreshSelector();}
          else{state.checked=false;row.classList.add('price-deactivated');compute(entry,entry.last);}
        },'button ghost');
        actionCell.append(remove);
      }else actionCell.append(el('span','price-base-tag','Obligatoria'));
      row.appendChild(actionCell);
      const errorRow=el('tr','price-validation-row'),errCell=el('td');
      errCell.colSpan=6;errCell.append(error);errorRow.append(errCell);
      entry.errorRow=errorRow;
      priceBody.append(row,errorRow);prices.push(entry);
      margin.addEventListener('input',()=>{entry.last='margen';compute(entry,'margen');});
      price.addEventListener('input',()=>{entry.last='precio';compute(entry,'precio');});
      state.addEventListener('change',()=>compute(entry,entry.last));
      compute(entry,entry.last);
    }
    const existing=producto?.precios||[];
    const originalBase=existing.find(x=>String(x.listaPrecioId)===String(baseList.id));
    addPrice(baseList,originalBase||{},false);
    for(const data of existing){
      const list=priceLists.find(item=>String(item.id)===String(data.listaPrecioId));
      if(list&&!list.es_base)addPrice(list,data,false);
    }
    const selector=el('select');selector.setAttribute('aria-label','Agregar lista de precios al producto');
    const refreshSelector=()=>{
      const previous=selector.value;selector.replaceChildren();
      const blank=el('option','','Selecciona otra lista de precios…');blank.value='';
      selector.append(blank);
      priceLists.filter(item=>!item.es_base&&item.activo&&
        !prices.some(p=>String(p.list.id)===String(item.id))).forEach(item=>{
          const opt=el('option','',item.nombre);opt.value=String(item.id);selector.append(opt);
        });
      selector.value=[...selector.options].some(o=>o.value===previous)?previous:'';
    };
    const addListButton=button('Agregar lista al producto',()=>{
      const selected=priceLists.find(item=>String(item.id)===selector.value);
      if(!selected)return;
      addPrice(selected,{},true);refreshSelector();
    },'button ghost');
    const priceToolbar=el('div','price-editor-toolbar');
    priceToolbar.append(selector,addListButton);
    priceArea.append(priceTable,priceToolbar);form.appendChild(priceArea);
    cost.addEventListener('input',()=>{
      for(const entry of prices){
        entry.costDisplay.value=cost.value;
        if(Number(entry.price.value||0)===0&&entry.margin.value===''&&
          Number(cost.value||0)>0){
          entry.margin.value=minimum.value||'0';entry.last='margen';
        }
        compute(entry,entry.last);
      }
    });
    minimum.addEventListener('change',()=>prices.forEach(x=>compute(x,x.last)));
    controls.lineaId.addEventListener('change',()=>{
      for(const entry of prices){
        if(entry.last==='margen'&&Number(entry.margin.value)<Number(minimum.value))
          entry.margin.value=minimum.value;
        compute(entry,entry.last);
      }
    });
    refreshSelector();
    if(producto)form.append(warehouseStock(producto,true));
    const barcodeHeading=el('h3','product-editor-section','Códigos de barras de venta');
    form.appendChild(barcodeHeading);
    form.appendChild(el('p','catalog-footnote product-editor-wide',
      'Cada código identifica una cantidad de unidades para venta. No se ingresa aquí código ni costo de proveedor.'));
    const barcodeRows=el('div','product-barcodes-list product-editor-wide');
    const selectedBarcodes=[];
    function addBarcode(data={}){
      const row=el('div','product-barcode-row');
      const type=selectField('Tipo de código de barras',cache.tipos_codigos_barras.filter(x=>x.activo),row,
        data.tipoCodigoBarraId??null);
      type.required=true;
      const code=inputField('Código de barras','text',row,data.codigoBarras||'',{required:true,maxLength:100});
      const quantity=inputField('Unidades por código','number',row,data.unidadesPorCodigo||'1',
        {required:true,min:0.001,step:0.001});
      const active=el('label','product-barcode-enabled');
      const checked=el('input');checked.type='checkbox';checked.checked=data.activo!==false;
      active.append(checked,el('span','','Activo'));row.append(active);
      const rm=button('Quitar código',()=>{row.remove();},'button ghost product-barcode-remove');
      row.append(rm);
      barcodeRows.append(row);
      selectedBarcodes.push({row,type,code,quantity,checked,id:data.id||null});
    }
    (producto?.codigosVenta||[]).forEach(addBarcode);
    const addCode=button('Agregar código de barras',()=>addBarcode(),
      'button ghost product-add-barcode');
    addCode.setAttribute('aria-label','Agregar código de barras al producto');
    form.append(addCode,barcodeRows);
    form.appendChild(el('p','product-editor-hint product-editor-wide',
      'Puedes registrar EAN-13, DUN-14, Code 39, Code 128 y otros tipos. Cada código debe ser único y tener unidades mayores que cero.'));
    const feedback=el('p','form-error','');feedback.hidden=true;form.appendChild(feedback);
    const actions=el('div','modal-footer product-editor-actions');
    const cancel=button('Cancelar',()=>modal.close());
    const submit=el('button','button primary','Guardar');submit.type='submit';
    add(actions,cancel,submit);form.appendChild(actions);
    form.addEventListener('submit',async(event)=>{
      event.preventDefault();
      if(busy)return;
      if(!form.checkValidity()){
        const invalid=form.querySelector(':invalid');
        invalid?.scrollIntoView({behavior:'smooth',block:'center'});
        invalid?.focus();
        const name=invalid?.closest('label')?.querySelector('span')?.textContent?.trim();
        feedback.textContent='Revisa el campo «'+(name||'obligatorio')+
          '»: selecciona o ingresa un valor válido para guardar el producto.';
        feedback.hidden=false;return;
      }
      const classification=Object.fromEntries(ATTRS.map(([field])=>[field,Number(controls[field].value)]));
      if(Object.values(classification).some(x=>!Number.isSafeInteger(x)||x<1)){
        feedback.textContent='Completa todas las clasificaciones antes de guardar.';
        feedback.hidden=false;return;
      }
      // Validar también en frontend la longitud definida por el tipo GS1.
      // Laravel conserva la validación definitiva. Evita enviar EAN-13 de 12 dígitos.
      const barcodeLengths={EAN13:13,EAN8:8,DUN14:14,ITF14:14,UPCA:12,UPCE:8};
      const codesSeen=new Set();
      for(const item of selectedBarcodes.filter(x=>x.row.isConnected)){
        const chosen=(cache.tipos_codigos_barras||[])
          .find(x=>String(x.id)===String(item.type.value));
        const typeCode=String(chosen?.codigo||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
        const code=item.code.value.trim();
        const length=barcodeLengths[typeCode];
        if(length && (code.length!==length || !/^[0-9]+$/.test(code))){
          item.code.focus();item.code.scrollIntoView({behavior:'smooth',block:'center'});
          feedback.textContent='Código '+(chosen?.nombre||chosen?.codigo||'de barras')+
            ' inválido: debe tener exactamente '+length+' dígitos numéricos. '+
            'Corrige el código o selecciona el tipo correspondiente.';
          feedback.hidden=false;return;
        }
        if(codesSeen.has(code)){
          item.code.focus();
          feedback.textContent='No puedes registrar el mismo código de barras dos veces en un producto.';
          feedback.hidden=false;return;
        }
        codesSeen.add(code);
      }
      const activePrices=prices.filter(item=>item.row.isConnected&&item.active.checked);
      const invalidPrice=activePrices.find(item=>{
        const monto=Number(item.price.value),margen=Number(item.margin.value);
        return !Number.isFinite(monto)||monto<0||(
          Number(cost.value)>0&&(!Number.isFinite(margen)||margen<Number(minimum.value))
        );
      });
      if(invalidPrice){
        invalidPrice.price.focus();
        invalidPrice.price.scrollIntoView({behavior:'smooth',block:'center'});
        feedback.textContent='La lista «'+invalidPrice.list.nombre+
          '» está por debajo del margen mínimo de '+minimum.value+' % para la línea seleccionada.';
        feedback.hidden=false;return;
      }
      const dto={
        sku:sku.value.trim(),nombre:nombre.value.trim(),descripcion:descripcion.value.trim(),
        activo:activo.checked,
        clasificacion:classification,
        presentacion:{
          ...(producto?.presentacion?.id?{id:Number(producto.presentacion.id)}:{}),
          nombre:producto?.presentacion?.nombre||'Unidad',
          // Mantener la presentación técnica heredada, ya no visible en Precios.
          codigoBarras:producto?.presentacion?.codigoBarras||null,
          unidadesPorEnvase:units.value,
          precioNeto:prices.find(item=>item.list.es_base)?.price.value||'0'
        },
        costoNeto:cost.value,
        stockMinimo:stockMinimo.value,
         ...(taxesCatalog!==null?{impuestoIds:[...taxesSelected].map(Number)}:{}),
         ...(administrarPresentaciones&&activo.checked?{presentacionesComerciales:filasPresentacion.filter(p=>p.card.isConnected).map(p=>({...(p.id?{id:Number(p.id)}:{}),nombre:p.name.value.trim(),factor:p.factor.value,activo:p.checked.checked}))}:{}),
        precios:prices.filter(item=>item.row.isConnected&&item.list.id!==null).map(item=>({
          listaPrecioId:Number(item.list.id),
          activo:item.list.es_base?true:item.active.checked,
          ...(Number(cost.value)>0&&item.last==='margen'&&item.margin.value!==''?
            {margenPorcentaje:item.margin.value}:{precioVenta:item.price.value})
        })),
        codigosVenta:selectedBarcodes.filter(x=>x.row.isConnected).map(item=>({
          ...(item.id?{id:Number(item.id)}:{}),
          tipoCodigoBarraId:Number(item.type.value),
          codigoBarras:item.code.value.trim(),
          unidadesPorCodigo:item.quantity.value,
          activo:item.checked.checked
        })),
      };
      busy=true;submit.disabled=true;feedback.hidden=true;
      try{
        if(producto)await api().updateProduct(producto.id,dto);
        else await api().createProduct(dto);
        modal.close();await loadProducts();
        message('');
      }catch(e){
        feedback.textContent=errorMessage(e);feedback.hidden=false;
        feedback.scrollIntoView({behavior:'smooth',block:'center'});
      }finally{busy=false;submit.disabled=false;}
    });
    document.body.appendChild(modal);
    modal.addEventListener('close',()=>modal.remove(),{once:true});
    modal.showModal();
    if(focusBarcodes){barcodeHeading.scrollIntoView({block:'start',behavior:'instant'});addCode.focus();}
  }
  function deactivate(product){
    const modal=el('dialog','modal catalog-dialog');
    const messageText=el('p','', 'Se desactivará '+product.nombre+
      '. Se conservarán su historia, presentaciones, ventas y stock. No se borrará de la base.');
    const ok=button('Confirmar desactivación',async()=>{
      ok.disabled=true;
      try {
        await api().deactivateProduct(product.id);
        modal.close();await loadProducts();
        message('Producto desactivado sin eliminar su historial.');
      }catch(e){message(errorMessage(e),true);ok.disabled=false;}
    },'button danger');
    add(modal,el('h2','','Desactivar producto'),messageText,
      add(el('div','modal-footer'),button('Cancelar',()=>modal.close()),ok));
    document.body.appendChild(modal);
    modal.addEventListener('close',()=>modal.remove(),{once:true});modal.showModal();
  }
  window.RutaHDProductosRemotos=Object.freeze({mount});
})();
