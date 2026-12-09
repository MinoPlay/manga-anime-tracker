(() => {
  const $ = (s, root=document) => root.querySelector(s);
  const $$ = (s, root=document) => [...root.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const STORE_KEY = 'myshelf-redesign-library-v1';
  const state = { page:'dashboard', type:'all', filter:'all', query:'', sort:'updated', discoverType:'anime', entries:[], selected:null, searchTimer:null };
  let sync = { sourceId:'', entries:[], deletedIds:[] };
  const totalOf = e => Number(state.selected?.type === 'manga' ? e.chapters : e.episodes) || 0;
  const units = e => e.type === 'manga' ? 'chapters' : 'episodes';
  const progressOf = e => Number(e.progress) || 0;
  const percent = e => { const t=Number(e.type==='manga'?e.chapters:e.episodes)||0; return t ? Math.min(100,Math.round(progressOf(e)/t*100)) : 0; };
  const statusName = s => ({'watching':'In progress','plan-to-watch':'Plan to watch','completed':'Completed','dropped':'Dropped','on_hold':'On hold'}[s] || String(s||'Unknown').replaceAll('-',' '));
  const image = e => e.logoUrl || e.thumbnail || '';
  const count = (filter,type='all') => state.entries.filter(e=>(type==='all'||e.type===type)&&(filter==='all'||e.status===filter)).length;
  function toast(message){const el=$('#toast');el.textContent=message;el.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('show'),2300);}
  function persist(){try{localStorage.setItem(STORE_KEY,JSON.stringify({...storage.library,_sync:sync}));$('#data-status').textContent='Saved in this browser';return true;}catch(e){toast('Could not save locally. Export a backup.');return false;}}
  function refresh(){state.entries=Array.isArray(storage.library?.entries)?storage.library.entries:[];renderAll();}
  async function init(forceRefresh=false){
    $('#data-status').textContent='Loading your library…';
    await storage.loadLibrary(forceRefresh);
    const cached=localStorage.getItem(STORE_KEY);
    let local=null;
    if(cached){try{const parsed=JSON.parse(cached);if(Array.isArray(parsed.entries)){const {_sync,...library}=parsed;local=library;if(_sync&&Array.isArray(_sync.entries)&&Array.isArray(_sync.deletedIds))sync=_sync;}}catch(e){console.warn('Local library cache could not be read',e);}}
    const cfg=storage.ghConfig||{};
    const sourceId=cfg.user&&cfg.repo?`github:${cfg.user}/${cfg.repo}/${cfg.path||'user_summary.json'}`:'published';
    if(sync.sourceId!==sourceId)sync={sourceId,entries:[],deletedIds:[]};
    if(storage.loadError){
      if(local)storage.library=local;
      $('#data-status').textContent=local?'Could not refresh collection; using browser data':'Could not load collection';
      toast('Could not refresh collection from GitHub');
    }else{
      const source=storage.library;
      if(forceRefresh)sync.deletedIds=[];
      else if(local)storage.library=StorageManager.mergeLibrary(source,local,sync.entries,sync.deletedIds);
      sync.entries=JSON.parse(JSON.stringify(source.entries));
      $('#data-status').textContent=persist()?'Updated from GitHub · saved in this browser':'Loaded collection; browser save failed';
    }
    refresh();
    $('#gh-user').value=cfg.user||'';$('#gh-repo').value=cfg.repo||'';$('#gh-path').value=cfg.path||'user_summary.json';$('#gh-pat').value=cfg.pat||'';
    $('#refresh-top').disabled=false;
  }
  function navigate(page,filter){state.page=page;if(filter!==undefined){state.filter=filter;state.type='all';} $$('.page').forEach(p=>p.classList.toggle('active',p.id==='page-'+page));$$('[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===page));$('#crumb-current').textContent=({dashboard:'Overview',library:'My library',add:'Discover & add',insights:'Insights'})[page];if(page==='library')renderLibrary();window.scrollTo({top:0,behavior:'smooth'});}
  function statCard(label,value,foot,icon,accent){return '<div class="stat-card" style="--accent:'+accent+';--glow:'+accent+'"><div class="stat-top"><span>'+label+'</span><span class="stat-icon">'+icon+'</span></div><div class="stat-value">'+value+'</div><div class="stat-foot">'+foot+'</div></div>';}
  function renderDashboard(){
    const anime=count('all','anime'),manga=count('all','manga'),watch=count('watching'),completed=count('completed');
    $('#stats-grid').innerHTML=statCard('TOTAL COLLECTION',state.entries.length,'Across anime & manga','▦','#a58bff')+statCard('ANIME TITLES',anime,'Series and films','▣','#73d6b1')+statCard('MANGA TITLES',manga,'Stories on the page','▤','#f2bd72')+statCard('COMPLETED',completed,'Stories finished','✦','#ef9ba5');
    $('#nav-total').textContent=state.entries.length;
    const ongoing=state.entries.filter(e=>e.status==='watching').sort((a,b)=>new Date(b.lastUpdated||0)-new Date(a.lastUpdated||0)).slice(0,3);
    $('#continue-grid').innerHTML=ongoing.length?ongoing.map(e=>{const p=percent(e),t=Number(e.type==='manga'?e.chapters:e.episodes)||'?';return '<article class="continue-card" data-entry="'+esc(e.id)+'"><img class="cover-small" src="'+esc(image(e))+'" onerror="this.style.visibility=\'hidden\'" alt=""><div class="continue-info"><h3>'+esc(e.title)+'</h3><p>'+esc(e.type.toUpperCase())+' · '+progressOf(e)+' / '+t+' '+units(e)+'</p><div class="progress-track"><div class="progress-fill" style="width:'+p+'%"></div></div><div class="progress-label"><span>Progress</span><b>'+p+'%</b></div></div></article>';}).join(''):'<div class="empty-state"><h3>Nothing in progress yet</h3><p>Add a title to start your next journey.</p></div>';
    const recent=[...state.entries].sort((a,b)=>new Date(b.lastUpdated||b.dateAdded||0)-new Date(a.lastUpdated||a.dateAdded||0)).slice(0,10);
    $('#recent-row').innerHTML=recent.map(e=>'<article class="poster-card" data-entry="'+esc(e.id)+'"><img src="'+esc(image(e))+'" alt="" loading="lazy" onerror="this.style.opacity=.15"><strong>'+esc(e.title)+'</strong><small>'+esc(statusName(e.status))+'</small></article>').join('');
    $('#filter-all-count').textContent=state.entries.length;
  }
  function filteredEntries(){
    let list=state.entries.filter(e=>(state.type==='all'||e.type===state.type)&&(state.filter==='all'||e.status===state.filter));
    const q=state.query.toLowerCase().trim();if(q)list=list.filter(e=>(e.title||'').toLowerCase().includes(q)||(e.englishTitle||e.alternative_titles_en||'').toLowerCase().includes(q));
    if(state.sort==='title')list.sort((a,b)=>(a.title||'').localeCompare(b.title||''));
    else if(state.sort==='progress')list.sort((a,b)=>percent(b)-percent(a));
    else if(state.sort==='score')list.sort((a,b)=>(Number(b.userScore||b.score)||0)-(Number(a.userScore||a.score)||0));
    else list.sort((a,b)=>new Date(b.lastUpdated||b.dateAdded||0)-new Date(a.lastUpdated||a.dateAdded||0));
    return list;
  }
  function renderLibrary(){
    const list=filteredEntries();$('#results-count').textContent=list.length+' title'+(list.length===1?'':'s');
    $('#library-empty').classList.toggle('hidden',list.length>0);
    $('#library-grid').classList.toggle('hidden',list.length===0);
    $('#library-grid').innerHTML=list.map(e=>{const p=percent(e),t=Number(e.type==='manga'?e.chapters:e.episodes)||0;return '<article class="library-card" data-entry="'+esc(e.id)+'"><div class="library-cover"><img src="'+esc(image(e))+'" alt="" loading="lazy" onerror="this.style.opacity=.12"><div class="cover-shade"></div><span class="status-pill '+esc(e.status)+'">'+esc(statusName(e.status))+'</span></div><div class="library-card-info"><h3>'+esc(e.title)+'</h3><div class="library-meta"><span>'+esc(e.type==='manga'?'Manga':'Anime')+'</span><span>'+(Number(e.userScore)>0?'★ '+esc(e.userScore):t?(progressOf(e)+' / '+t):'—')+'</span></div><div class="card-progress"><span style="width:'+p+'%"></span></div></div></article>';}).join('');
    $$('#type-switch button').forEach(b=>b.classList.toggle('selected',b.dataset.type===state.type));
    $$('#status-filters button').forEach(b=>b.classList.toggle('selected',b.dataset.filter===state.filter));
    $('#nav-total').textContent=state.entries.length;
  }
  function renderInsights(){
    const completed=count('completed'),total=state.entries.length,episodes=state.entries.filter(e=>e.type==='anime').reduce((s,e)=>s+progressOf(e),0),chapters=state.entries.filter(e=>e.type==='manga').reduce((s,e)=>s+progressOf(e),0);
    $('#insight-summary').innerHTML='<div class="insight-stat"><div class="eyebrow">EPISODES WATCHED</div><strong>'+episodes.toLocaleString()+'</strong><span>Across your anime collection</span></div><div class="insight-stat"><div class="eyebrow">CHAPTERS READ</div><strong>'+chapters.toLocaleString()+'</strong><span>Across your manga collection</span></div>';
    const rows = entries => {
      const max=Math.max(1,...entries.map(([,n])=>n));
      return entries.map(([name,n])=>'<div class="genre-row"><span>'+esc(name)+'</span><div class="genre-track"><span style="width:'+(n/max*100)+'%"></span></div><b>'+n.toLocaleString()+'</b></div>').join('');
    };
    const genres=new Map();state.entries.forEach(e=>{if(Array.isArray(e.genres))new Set(e.genres.map(g=>typeof g==='string'?g:g?.name).filter(name=>typeof name==='string'&&name.trim()).map(name=>name.trim())).forEach(name=>genres.set(name,(genres.get(name)||0)+1));});
    const top=[...genres].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,7);
    $('#genre-panel').classList.toggle('hidden',!top.length);$('#insight-layout').classList.toggle('no-genres',!top.length);
    $('#genre-chart').innerHTML=rows(top);
    const pct=total?Math.round(completed/total*100):0;$('#completion-ring').style.setProperty('--pct',pct+'%');$('#completion-ring').innerHTML='<strong>'+pct+'%</strong>';$('#completion-caption').textContent=completed+' of '+total+' titles completed';
    const statuses=[['In progress','watching'],['Planned','plan-to-watch'],['Completed','completed'],['On hold','on_hold'],['Dropped','dropped']];
    const known=new Set(statuses.map(([,status])=>status)),other=state.entries.filter(e=>!known.has(e.status)).length;
    $('#status-chart').innerHTML=rows([...statuses.map(([label,status])=>[label,count(status)]),...(other?[['Other',other]]:[])]);
    $('#type-chart').innerHTML=rows([['Anime',count('all','anime')],['Manga',count('all','manga')],...(state.entries.some(e=>e.type!=='anime'&&e.type!=='manga')?[['Other',state.entries.filter(e=>e.type!=='anime'&&e.type!=='manga').length]]:[])]);
    const scores=state.entries.map(e=>Number(e.userScore)).filter(n=>Number.isInteger(n)&&n>=1&&n<=10);
    $('#rating-chart').innerHTML=scores.length?'<p class="muted">'+(scores.reduce((sum,n)=>sum+n,0)/scores.length).toFixed(1)+' / 10 average · '+scores.length+' rated title'+(scores.length===1?'':'s')+'</p>'+rows(Array.from({length:10},(_,i)=>{const score=10-i;return [score+' / 10',scores.filter(n=>n===score).length];})):'<p class="muted">No personal ratings yet.</p>';
    const watched=state.entries.filter(e=>e.type==='anime'&&Number.isFinite(Number(e.progress))&&Number(e.progress)>0);
    const withDuration=watched.filter(e=>Number.isFinite(Number(e.duration))&&Number(e.duration)>0);
    const seconds=withDuration.reduce((sum,e)=>sum+Number(e.progress)*Number(e.duration),0);
    const missing=watched.length-withDuration.length;
    const formatTime=(n,unit)=>{const rounded=Math.round(n*10)/10;return rounded.toLocaleString()+' '+unit+(rounded===1?'':'s');};
    $('#watch-time').textContent=withDuration.length?formatTime(seconds/3600,'hour')+' · '+formatTime(seconds/86400,'day'):'Unavailable';
    $('#watch-time-detail').textContent=withDuration.length?'Estimated from logged episodes and MAL average episode durations; rewatches are not included.'+(missing?' Missing duration for '+missing+' watched title'+(missing===1?'':'s')+'.':''):watched.length?'Watch time unavailable: episode durations are missing for watched titles.':'Watch time unavailable: no watched episodes.';
  }
  function renderAll(){renderDashboard();renderLibrary();renderInsights();}
  function openDetail(id){
    const e=state.entries.find(x=>String(x.id)===String(id));if(!e)return;state.selected=e;
    const t=Number(e.type==='manga'?e.chapters:e.episodes)||0,p=progressOf(e);
    $('#detail-content').innerHTML='<div class="detail-hero"><img src="'+esc(image(e))+'" alt="" onerror="this.style.opacity=.15"><div><div class="eyebrow">'+esc(e.type.toUpperCase())+' · MAL '+esc(e.malId||'—')+'</div><h2 id="detail-title">'+esc(e.title)+'</h2><p>'+esc(e.englishTitle||e.alternative_titles_en||'')+'</p><div class="detail-tags">'+(e.genres||[]).slice(0,4).map(g=>'<span>'+esc(typeof g==='string'?g:g.name)+'</span>').join('')+'</div></div></div><div class="detail-form"><label class="field-label">Status<select id="edit-status"><option value="watching">In progress</option><option value="plan-to-watch">Plan to watch</option><option value="completed">Completed</option><option value="dropped">Dropped</option><option value="on_hold">On hold</option></select></label><label class="field-label">Your rating (0–10)<input id="edit-score" type="number" min="0" max="10" step="1" value="'+esc(e.userScore||0)+'"></label></div><div class="detail-progress"><div class="detail-progress-top"><span>Progress · '+(e.type==='manga'?'Chapters':'Episodes')+'</span><b id="progress-value">'+p+(t?' / '+t:'')+'</b></div><input id="edit-progress" type="range" min="0" max="'+Math.max(t,p,1)+'" value="'+p+'"></div><div class="modal-actions"><button class="secondary-btn" id="delete-entry">Remove title</button><button class="primary-btn" id="save-entry">Save changes</button></div>';
    const malId=[e.malId,e.jikanId].find(id=>/^[1-9]\d*$/.test(String(id)));
    if(malId&&(e.type==='anime'||e.type==='manga')){
      const link=document.createElement('a');
      link.href='https://myanimelist.net/'+e.type+'/'+malId;
      link.target='_blank';link.rel='noopener noreferrer';link.className='text-link';link.textContent='View on MyAnimeList ↗';
      $('.detail-tags',$('#detail-content')).after(link);
    }
    $('#edit-status').value=e.status||'plan-to-watch';
    $('#edit-status').addEventListener('change',()=>{if($('#edit-status').value==='completed'&&t){$('#edit-progress').value=t;$('#progress-value').textContent=t+' / '+t;}});
    $('#edit-progress').addEventListener('input',ev=>$('#progress-value').textContent=ev.target.value+(t?' / '+t:''));
    $('#save-entry').onclick=()=>{const status=$('#edit-status').value;const progress=Number($('#edit-progress').value)||0;const score=Math.max(0,Math.min(10,Number($('#edit-score').value)||0));storage.updateEntry(e.id,{status,progress,userScore:score,lastUpdated:new Date().toISOString()});persist();refresh();closeModal('detail-modal');toast('Changes saved');};
    $('#delete-entry').onclick=()=>{if(confirm('Remove '+e.title+' from your library?')){storage.deleteEntry(e.id);if(!sync.deletedIds.includes(e.id))sync.deletedIds.push(e.id);persist();refresh();closeModal('detail-modal');toast('Title removed');}};
    $('#detail-modal').classList.add('open');
  }
  function closeModal(id){(id?$('#'+id):null)?.classList.remove('open');}
  function exportLibrary(){const blob=new Blob([JSON.stringify(storage.library,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='myshelf-library.json';a.click();URL.revokeObjectURL(url);toast('Library exported');}
  async function searchTitles(){
    const q=$('#discover-input').value.trim();if(!q)return;const type=state.discoverType;const box=$('#discover-results');box.innerHTML='<div class="discover-placeholder"><span>⌕</span><p>Searching MyAnimeList…</p></div>';
    try{const res=await fetch('https://api.jikan.moe/v4/'+(type==='manga'?'manga':'anime')+'?q='+encodeURIComponent(q)+'&limit=10&sfw=true');if(!res.ok)throw new Error('Search unavailable ('+res.status+')');const json=await res.json();const results=json.data||[];if(!results.length){box.innerHTML='<div class="discover-placeholder"><h3>No results found</h3><p>Try another title.</p></div>';return;}
      box.innerHTML=results.map(x=>'<article class="result-card"><img src="'+esc(x.images?.webp?.image_url||x.images?.jpg?.image_url||'')+'" alt=""><div class="result-main"><h3>'+esc(x.title)+'</h3><p>'+esc(x.title_english||'')+'<br>'+esc(x.type||'')+' · '+esc(x.year||x.published?.from?.slice(0,4)||'')+' · ★ '+esc(x.score||'—')+'</p></div><button class="primary-btn" data-add-mal="'+esc(x.mal_id)+'" data-title="'+esc(x.title)+'">＋ Add</button></article>').join('');
      results.forEach(x=>{const btn=$('[data-add-mal="'+x.mal_id+'"]',box);if(btn)btn.onclick=()=>addFromMal(x,type);});
    }catch(err){box.innerHTML='<div class="discover-placeholder"><h3>Search unavailable</h3><p>'+esc(err.message)+'</p></div>';}
  }
  function addFromMal(x,type){
    if(state.entries.some(e=>Number(e.malId)===Number(x.mal_id)&&e.type===type)){toast('Already in your library');return;}
    const entry={id:type+'_'+x.mal_id+'_mal',malId:x.mal_id,type,title:x.title,englishTitle:x.title_english||'',japaneseTitle:x.title_japanese||'',episodes:type==='anime'?x.episodes:null,chapters:type==='manga'?x.chapters:null,volumes:x.volumes||null,logoUrl:x.images?.webp?.large_image_url||x.images?.jpg?.large_image_url||'',synopsis:x.synopsis||'',genres:(x.genres||[]).map(g=>g.name),score:x.score||0,userScore:0,status:'plan-to-watch',progress:0,rewatch_count:0,dateAdded:new Date().toISOString(),lastUpdated:new Date().toISOString()};
    sync.deletedIds=sync.deletedIds.filter(id=>id!==entry.id);
    storage.library.entries.unshift(entry);persist();refresh();toast('Added to your library');navigate('library');
  }
  document.addEventListener('click',e=>{
    const page=e.target.closest('[data-page]');if(page){e.preventDefault();navigate(page.dataset.page,page.dataset.filter);return;}
    const entry=e.target.closest('[data-entry]');if(entry){openDetail(entry.dataset.entry);return;}
    const quick=e.target.closest('[data-quick]');if(quick){navigate('library',quick.dataset.quick);return;}
    if(e.target.closest('[data-close]')){closeModal('detail-modal');closeModal('settings-modal');}
  });
  $$('#type-switch button').forEach(b=>b.onclick=()=>{state.type=b.dataset.type;renderLibrary();});
  $$('#status-filters button').forEach(b=>b.onclick=()=>{state.filter=b.dataset.filter;renderLibrary();});
  $('#library-search').addEventListener('input',e=>{state.query=e.target.value;renderLibrary();});
  $('#sort-select').addEventListener('change',e=>{state.sort=e.target.value;renderLibrary();});
  $('#clear-filters').onclick=()=>{state.query='';state.type='all';state.filter='all';$('#library-search').value='';renderLibrary();};
  $$('#discover-type button').forEach(b=>b.onclick=()=>{$$('#discover-type button').forEach(x=>x.classList.toggle('selected',x===b));state.discoverType=b.dataset.type;});
  $('#discover-submit').onclick=searchTitles;$('#discover-input').addEventListener('keydown',e=>{if(e.key==='Enter')searchTitles();});
  $('#discover-input').addEventListener('input',()=>{clearTimeout(state.searchTimer);state.searchTimer=setTimeout(()=>{if($('#discover-input').value.trim().length>2)searchTitles();},700);});
  $('#export-btn').onclick=exportLibrary;$('#export-top').onclick=exportLibrary;
  $('#refresh-top').onclick=async()=>{const button=$('#refresh-top');if(button.disabled||!confirm('Replace this browser\'s library with the latest data from GitHub? Local edits, additions and removals will be discarded.'))return;button.disabled=true;button.setAttribute('aria-busy','true');try{await init(true);}finally{button.disabled=false;button.removeAttribute('aria-busy');}};
  $('#import-file').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{const data=JSON.parse(await f.text());if(!Array.isArray(data.entries))throw new Error('Invalid library file');storage.library=data;sync.deletedIds=[];persist();refresh();toast('Library imported');}catch(err){toast('Import failed: '+err.message);}e.target.value='';};
  function showSettings(){$('#settings-modal').classList.add('open');}
  $('#settings-open').onclick=showSettings;$('#settings-top').onclick=showSettings;
  $('#github-sync').onclick=async()=>{const user=$('#gh-user').value.trim(),repo=$('#gh-repo').value.trim(),pat=$('#gh-pat').value.trim(),path=$('#gh-path').value.trim()||'user_summary.json';if(!user||!repo||!pat){$('#settings-message').textContent='Enter username, repository and token to sync.';return;}storage.saveGhConfig(user,repo,pat,path);storage.library={...storage.library,entries:state.entries};$('#settings-message').textContent='Syncing…';const ok=await storage.saveLibrary();$('#settings-message').textContent=ok?'Synced to GitHub.':'Sync failed. Check token permissions and repository path.';if(ok)toast('GitHub sync complete');};
  ['detail-modal','settings-modal'].forEach(id=>$('#'+id).addEventListener('click',e=>{if(e.target.id===id)closeModal(id);}));
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){closeModal('detail-modal');closeModal('settings-modal');}if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();navigate('library');$('#library-search').focus();}});
  init();
})();