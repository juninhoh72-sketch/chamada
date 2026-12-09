'use strict';
const $=s=>document.querySelector(s),main=$('#main'),dialog=$('dialog');
const blank=()=>({version:1,classes:[],lessons:[]});
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>crypto.randomUUID();
const localDate=(d=new Date())=>new Date(d-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
const format=t=>t.slice(0,10).split('-').reverse().join('/')+' às '+t.slice(11);
const btn=(label,action,id='',cls='')=>`<button class="${cls}" data-act="${action}" data-id="${esc(id)}">${label}</button>`;
const input=(label,name,type='text',value='',extra='')=>`<label>${label}<input required type="${type}" name="${name}" value="${esc(value)}" ${extra}></label>`;
const caption=c=>c.name+' · '+c.school+' · '+c.year;
let db,state,view='Hoje',selected='',filterClass='',filterDay='',submitAction,backupTime='',busy=false;
const currentClass=()=>state.classes.find(c=>c.id===selected);
const currentLesson=()=>state.lessons.find(l=>l.id===selected);
const tabs=['Hoje','Turmas','Histórico','Backup'];
const opts=(classes,value)=>classes.map(c=>`<option value="${esc(c.id)}" ${c.id===value?'selected':''}>${esc(caption(c))}</option>`).join('');
function go(page,id=''){view=page;selected=id;render();window.scrollTo(0,0)}
function modal(title,fields,fn,label='Salvar'){submitAction=fn;$('#title').textContent=title;$('#fields').innerHTML=fields;$('#error').textContent='';$('#ok').textContent=label;dialog.showModal()}
$('#cancel').onclick=()=>dialog.close();
$('#form').onsubmit=async e=>{e.preventDefault();if(busy)return;$('#ok').disabled=true;try{await submitAction(new FormData(e.target));dialog.close()}catch(err){$('#error').textContent=err.message}finally{$('#ok').disabled=false}};
const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('caderno-update'):null;
function refresh(){const tx=db.transaction('data');const r=tx.objectStore('data').get('book');r.onsuccess=()=>{state=r.result||blank();render()};const m=tx.objectStore('data').get('backup');m.onsuccess=()=>{backupTime=m.result||'';if(view==='Backup')render()}}
if(channel)channel.onmessage=()=>{if(db)refresh()};
function change(fn){return new Promise((resolve,reject)=>{const tx=db.transaction('data','readwrite'),store=tx.objectStore('data'),r=store.get('book');let next,issue;
r.onsuccess=()=>{try{next=r.result||blank();fn(next);store.put(next,'book')}catch(err){issue=err;tx.abort()}};
tx.oncomplete=()=>{state=next;render();channel?.postMessage(1);resolve()};tx.onabort=()=>reject(issue||new Error('Falha ao salvar no aparelho. Verifique o espaço disponível.'))})}
function rows(list){return list.slice().sort((a,b)=>b.time.localeCompare(a.time)).map(l=>`<article class="row line"><div><strong>${esc(l.label)}</strong><small>${format(l.time)} · ${l.done?'Concluída':'Em andamento'}</small></div>${btn('Abrir','lesson',l.id)}</article>`).join('')||'<p>Nenhuma chamada neste período.</p>'}
function render(){if(!state)return;
$('nav').innerHTML=tabs.map(t=>btn(t,'tab',t,(view===t||view==='Turma'&&t==='Turmas'||view==='Chamada'&&t==='Hoje')?'on':'')).join('');
const cls=currentClass(),lesson=currentLesson();
if(view==='Turma'&&!cls||view==='Chamada'&&!lesson){go('Hoje');return}
if(view==='Hoje'){const date=new Date().toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long'});
main.innerHTML=`<small>${date}</small><h1>Chamada de hoje</h1><section class="hero"><h2>${state.classes.length?'Registrar uma aula':'Sua primeira turma'}</h2><p>${state.classes.length?'Escolha a turma para começar a chamada.':'Cadastre a escola e a turma. Depois, acrescente os alunos em ordem de chamada.'}</p>${state.classes.length?btn('Nova chamada','newLesson','','primary'):btn('Cadastrar turma','addClass','','primary')}</section><h2>Aulas de hoje</h2>${rows(state.lessons.filter(l=>l.time.startsWith(localDate().slice(0,10))))}`;}
if(view==='Turmas')main.innerHTML=`<div class="bar"><h1>Minhas turmas</h1>${btn('Adicionar turma','addClass','','primary')}</div>${state.classes.map(c=>`<div class="row line"><div><strong>${esc(c.name)}</strong><small>${esc(c.school)} · ${c.year} · ${c.students.length} alunos</small></div>${btn('Abrir turma','class',c.id)}</div>`).join('')||'<p>Cadastre sua primeira turma para adicionar os alunos.</p>'}`;
if(view==='Turma')main.innerHTML=btn('Turmas','tab','Turmas','back')+`<small>${esc(cls.school)} · ${cls.year}</small><h1>${esc(cls.name)}</h1><div class="bar"><h2>Alunos (${cls.students.length})</h2><div class="controls">${btn('Adicionar aluno','student')}${btn('Nova chamada','newLesson',cls.id,'primary')}</div></div>`+cls.students.map(s=>`<div class="row line"><span class="num">${s.num}</span><strong class="name">${esc(s.name)}</strong>${btn('Editar','student',s.id)}${btn('Retirar','remove',s.id)}</div>`).join('')+`<footer>${btn('Remover turma','removeClass',cls.id)}</footer>`;
if(view==='Histórico')main.innerHTML=`<h1>Histórico de chamadas</h1><div class="panel controls"><label>Turma<select id="filterClass"><option value="">Todas as turmas</option>${opts(state.classes,filterClass)}</select></label><label>Data<input type="date" id="filterDay" value="${esc(filterDay)}"></label></div>`+rows(state.lessons.filter(l=>(!filterClass||l.cid===filterClass)&&(!filterDay||l.time.startsWith(filterDay))));
if(view==='Chamada'){const counts=[0,0,0];lesson.students.forEach(s=>counts[s.mark]++);main.innerHTML=btn('Histórico','tab','Histórico','back')+`<small>${format(lesson.time)} · ${lesson.done?'Concluída':'Em andamento'}</small><h1>${esc(lesson.label)}</h1><section class="hero"><h2>${counts[1]} presentes · ${counts[2]} faltas</h2><p>${counts[0]} sem marcar</p><div class="controls">${counts[0]?btn('Marcar restantes como presentes','remaining'):''}${!lesson.done&&!counts[0]?btn('Concluir chamada','finish','','primary'):''}</div></section>`+lesson.students.map(s=>`<div class="row line"><span class="num">${s.num}</span><strong class="name">${esc(s.name)}</strong><div class="controls">${[1,2].map(m=>`<button class="${m===1?'yes':'no'}" aria-pressed="${s.mark===m}" data-act="mark" data-id="${esc(s.id)}" data-mark="${m}">${m===1?'Presente':'Falta'}</button>`).join('')}</div></div>`).join('')}
if(view==='Backup')main.innerHTML=`<h1>Backup do caderno</h1><div id="drive-panel"></div><section class="panel"><h2>Exportar uma cópia</h2><p>Guarde todas as turmas, listas e chamadas em um arquivo. Transfira esse arquivo para o celular para ter uma cópia de reserva.</p><p>Última exportação neste aparelho: ${backupTime?format(backupTime):'nenhuma'}.</p>${btn('Exportar backup','export','','primary')}</section><section class="panel"><h2>Restaurar um backup</h2><p>O arquivo escolhido substituirá os registros deste aparelho. Você poderá conferir as quantidades antes de confirmar.</p><label>Selecionar arquivo de backup<input id="restore" type="file" accept=".json,application/json"></label></section>`;
if(typeof refreshDriveSnapshot==='function') refreshDriveSnapshot();
}
const findClass=(book,id)=>{const c=book.classes.find(x=>x.id===id);if(!c)throw Error('Turma indisponível.');return c};
const textValue=(f,key)=>{const v=String(f.get(key)||'').trim();if(!v)throw Error('Preencha todos os campos.');return v};
function validBackup(b){const id=v=>typeof v==='string'&&/^[a-zA-Z0-9-]{1,80}$/.test(v),str=v=>typeof v==='string'&&v.trim().length>0;
const unique=a=>Array.isArray(a)&&a.every(x=>x&&id(x.id))&&new Set(a.map(x=>x.id)).size===a.length;
const roster=a=>unique(a)&&new Set(a.map(s=>s.num)).size===a.length&&a.every(s=>str(s.name)&&Number.isSafeInteger(s.num)&&s.num>0);
return b&&b.version===1&&unique(b.classes)&&unique(b.lessons)&&b.classes.every(c=>str(c.name)&&str(c.school)&&/^\d{4}$/.test(c.year)&&roster(c.students))&&b.lessons.every(l=>b.classes.some(c=>c.id===l.cid)&&str(l.label)&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(l.time)&&Number.isFinite(Date.parse(l.time))&&typeof l.done==='boolean'&&roster(l.students)&&l.students.every(s=>[0,1,2].includes(s.mark)&&(!l.done||s.mark!==0)))}
async function act(a,id,el){
if(a==='tab')return go(id);if(a==='class')return go('Turma',id);if(a==='lesson')return go('Chamada',id);
if(a==='addClass')return modal('Adicionar turma',input('Escola','school','text','','placeholder="Ex.: Lions Clube" maxlength="100"')+input('Turma','name','text','','placeholder="Ex.: 1º A" maxlength="80"')+input('Ano letivo','year','number',new Date().getFullYear(),'min="1900" max="9999"'),async f=>{const c={id:uid(),school:textValue(f,'school'),name:textValue(f,'name'),year:textValue(f,'year'),students:[]};await change(b=>{if(b.classes.some(x=>caption(x).toLocaleLowerCase()===caption(c).toLocaleLowerCase()))throw Error('Essa turma já existe.');b.classes.push(c)});go('Turma',c.id)});
const cid=selected;
if(a==='removeClass'){
  const turma=findClass(state,id);
  const calls=state.lessons.filter(lesson=>lesson.cid===id);
  const counts=`${turma.students.length} ${turma.students.length===1?'aluno':'alunos'} e ${calls.length} ${calls.length===1?'chamada':'chamadas'}`;
  return modal('Remover turma?',`<p>Remover <strong>${esc(caption(turma))}</strong> do caderno? Isso também apaga ${counts} desta turma do tablet.</p>`,async()=>{
    await change(book=>{
      const latest=findClass(book,id);
      const latestCalls=book.lessons.filter(lesson=>lesson.cid===id);
      if(latest.students.length!==turma.students.length||latestCalls.length!==calls.length){
        throw Error('A turma mudou enquanto esta janela estava aberta. Cancele e revise antes de remover.');
      }
      book.classes=book.classes.filter(item=>item.id!==id);
      book.lessons=book.lessons.filter(lesson=>lesson.cid!==id);
    });
    if(filterClass===id)filterClass='';
    go('Turmas');
  },'Remover turma');
}
if(a==='student'){const c=currentClass(),s=c.students.find(x=>x.id===id);
return modal(s?'Editar aluno':'Adicionar aluno',input('Número de chamada','num','number',s?.num??(Math.max(0,...c.students.map(x=>x.num))+1),'min="1" max="9999"')+input('Nome do aluno','name','text',s?.name||'','maxlength="160"'),f=>change(b=>{const list=findClass(b,cid).students,num=Number(f.get('num')),name=textValue(f,'name');if(list.some(x=>x.num===num&&x.id!==id))throw Error('Já existe um aluno com esse número.');if(id){const old=list.find(x=>x.id===id);if(!old)throw Error('Aluno retirado da turma.');Object.assign(old,{name,num})}else list.push({id:uid(),name,num});list.sort((a,b)=>a.num-b.num)}))}
if(a==='remove'){const s=currentClass().students.find(x=>x.id===id);return modal('Retirar aluno',`<p>Retirar <strong>${esc(s.name)}</strong> das próximas chamadas? As aulas já registradas serão preservadas.</p>`,()=>change(b=>{const c=findClass(b,cid);c.students=c.students.filter(s=>s.id!==id)}),'Retirar')}
if(a==='newLesson')return modal('Nova chamada',`<label>Turma<select name="cid">${opts(state.classes,id)}</select></label>`+input('Data e horário da aula','time','datetime-local',localDate()),async f=>{const lid=uid();await change(b=>{const c=findClass(b,f.get('cid')),time=f.get('time');if(!c.students.length)throw Error('Adicione alunos a essa turma antes de iniciar a chamada.');if(b.lessons.some(l=>l.cid===c.id&&l.time===time))throw Error('Já existe uma chamada para essa turma nesse horário. Abra pelo histórico.');b.lessons.push({id:lid,cid:c.id,time,label:caption(c),done:false,students:c.students.map(s=>({...s,mark:0}))})});go('Chamada',lid)},'Iniciar chamada');
if(['mark','finish','remaining'].includes(a)){const m=Number(el.dataset.mark);return change(b=>{const l=b.lessons.find(x=>x.id===cid);if(!l)throw Error('Aula indisponível.');if(a==='mark')l.students.find(s=>s.id===id).mark=m;if(a==='remaining')l.students.forEach(s=>{if(!s.mark)s.mark=1});if(a==='finish'&&l.students.every(s=>s.mark))l.done=true})}
if(a==='export'){const url=URL.createObjectURL(new Blob([JSON.stringify(state)],{type:'application/json'})),link=document.createElement('a');link.href=url;link.download='chamada-'+localDate().replace(':','h')+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);const tx=db.transaction('data','readwrite');tx.objectStore('data').put(localDate(),'backup');tx.oncomplete=refresh;}
}
document.addEventListener('click',async e=>{const el=e.target.closest('[data-act]');if(!el||busy)return;busy=true;try{await act(el.dataset.act,el.dataset.id,el)}catch(err){alert(err.message)}finally{busy=false}});
document.addEventListener('change',async e=>{const t=e.target;if(t.id==='filterDay'){filterDay=t.value;render()}if(t.id==='filterClass'){filterClass=t.value;render()}if(t.id==='restore'&&t.files.length){try{const b=JSON.parse(await t.files[0].text());if(!validBackup(b))throw Error();confirmRestore(b,'Restaurar neste aparelho?')}catch{alert('Arquivo inválido. Escolha um backup exportado pelo Caderno de chamada.')}t.value=''}});
function confirmRestore(book, title) {
  modal(title, `<p>A cópia contém <strong>${book.classes.length} turmas</strong> e <strong>${book.lessons.length} chamadas</strong>. Restaurar substitui os dados atuais do tablet. Se precisar guardar a versão atual, cancele e exporte um backup primeiro.</p>`,
    async () => {
      await change(current => {
        current.classes = book.classes;
        current.lessons = book.lessons;
      });
      go('Hoje');
    }, 'Substituir e restaurar');
}
const req=indexedDB.open('caderno-de-chamada',1);
req.onupgradeneeded=()=>req.result.createObjectStore('data');req.onsuccess=()=>{db=req.result;refresh()};req.onerror=()=>{main.textContent='Não foi possível abrir o armazenamento. Abra o app no navegador em modo normal.'};
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{$('#offline').textContent='Disponível offline'}).catch(()=>{$('#offline').textContent='Acesso offline indisponível'});else $('#offline').textContent='Acesso offline indisponível';
