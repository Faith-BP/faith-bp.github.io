const { createClient } = window.supabase;
const sb = createClient(APP_CONFIG.supabaseUrl, APP_CONFIG.supabasePublishableKey);
const $=id=>document.getElementById(id), esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const localDate=d=>{const x=new Date(d.getTime()-d.getTimezoneOffset()*60000);return x.toISOString().slice(0,10)};
const addDays=(s,n)=>{const d=new Date(`${s}T00:00:00`);d.setDate(d.getDate()+n);return localDate(d)};
const monthStart=s=>`${s.slice(0,7)}-01`;
const addMonths=(s,n)=>{const d=new Date(`${s.slice(0,7)}-01T00:00:00`);d.setMonth(d.getMonth()+n);return localDate(d)};
const fmtDate=s=>new Intl.DateTimeFormat('en-SG',{weekday:'long',day:'numeric',month:'short',year:'numeric'}).format(new Date(`${s}T00:00:00`));
const fmtShortDate=s=>new Intl.DateTimeFormat('en-SG',{weekday:'short',day:'numeric',month:'short'}).format(new Date(`${s}T00:00:00`));
const fmtMonth=s=>new Intl.DateTimeFormat('en-SG',{month:'long',year:'numeric'}).format(new Date(`${s.slice(0,7)}-01T00:00:00`));
const fmtTime=t=>{const [h,m]=t.slice(0,5).split(':').map(Number),ap=h>=12?'PM':'AM',hh=h%12||12;return `${hh}:${String(m).padStart(2,'0')} ${ap}`};
const mins=t=>{const [h,m]=t.slice(0,5).split(':').map(Number);return h*60+m};
const tm=m=>`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}:00`;
const slots=(a,b,step=30)=>{const out=[];for(let m=mins(a);m<mins(b);m+=step)out.push(tm(m));return out};
const toast=m=>{ $('toast').textContent=m;$('toast').classList.remove('hidden');clearTimeout(window.__toast);window.__toast=setTimeout(()=>$('toast').classList.add('hidden'),5000)};
const state={user:null,profile:null,resources:[],organ:[],bookings:[],selection:null,roomSelections:{},date:localDate(new Date()),roomWeek:localDate(new Date()),roomName:'Resource Room',dashboardMonth:monthStart(localDate(new Date())),dashboardBookings:[],zionBookings:[],pending:null,syncing:false,submitting:false,cancelActions:{}};

async function load(){
 const status=$('appStatus'); if(status){status.classList.add('hidden');status.textContent='';}
 const [r,o,b]=await Promise.all([
  sb.from('resources').select('*').eq('active',true).order('name'),
  sb.from('chms_practice_sessions').select('*,resources(name)').eq('status','confirmed').gte('booking_date',localDate(new Date())).order('booking_date').order('start_time'),
  sb.from('v_upcoming_resource_bookings').select('*').gte('booking_date',localDate(new Date())).order('booking_date').order('slot_start')
 ]);
 if(r.error)throw new Error('Loading resources failed: '+r.error.message);if(o.error)throw new Error('Loading CHMS sessions failed: '+o.error.message);if(b.error)throw new Error('Loading bookings failed: '+b.error.message);
 state.resources=r.data||[];state.organ=o.data||[];state.bookings=b.data||[];
 populateRoomSelectors();populateZionRoomFilter();renderAll();
 await loadDashboard();
}
const resource=name=>state.resources.find(r=>r.name===name);
const bySlot=(rid,date,slot)=>state.bookings.find(b=>b.resource_id===rid&&b.booking_date===date&&b.slot_start.slice(0,5)===slot.slice(0,5));
function groupRange(groupId){const rows=state.bookings.filter(b=>b.booking_group_id===groupId).sort((a,b)=>a.slot_start.localeCompare(b.slot_start));if(!rows.length)return null;const step=Number(rows[0].resource_slot_minutes||30);return {start:rows[0].slot_start,end:tm(mins(rows[rows.length-1].slot_start)+step),slots:rows.length};}
function groupRanges(rows,slotMinutes){const sorted=[...rows].sort((a,b)=>a.slot_start.localeCompare(b.slot_start));const out=[];for(const row of sorted){const last=out[out.length-1];if(last&&mins(row.slot_start)===mins(last.end))last.end=tm(mins(row.slot_start)+slotMinutes);else out.push({start:row.slot_start,end:tm(mins(row.slot_start)+slotMinutes),user:row.display_name});}return out;}
function grid(rid,date,allowed,sessionId=null){return `<div class="slots">${allowed.map(s=>{const b=bySlot(rid,date,s),mine=b?.user_id===state.user?.id,selected=sessionId ? (state.selection?.resourceId===rid&&state.selection?.date===date&&(state.selection.sessionId||null)===(sessionId||null)&&state.selection.slots.includes(s)) : (state.roomSelections[date]?.resourceId===rid&&state.roomSelections[date].slots.includes(s)),selectable=!b;return `<button ${selectable?`data-slot="${s}" data-rid="${rid}" data-date="${date}" data-session="${sessionId||''}`:''}" class="slot ${b?(mine?'mine':'taken'):(selected?'selected':'available')}" ${b?'disabled':''}><b>${fmtTime(s)}</b><span>${b?esc(b.display_name):'Available'}</span><small>${b?(mine?'Your booking':'Booked'):(selected?'Selected':'Tap to select')}</small></button>`}).join('')}</div>`;}
function renderOrgan(){const root=$('organSessions');const s1Sessions=state.organ.filter(s=>s.resources?.name==='Sanctuary 1' && String(s.purpose||'').trim().toLowerCase()==='fbpc organ practice');root.innerHTML=s1Sessions.length?s1Sessions.map(s=>`<article class="card"><div class="row"><div><h2>${fmtDate(s.booking_date)}</h2><div>${fmtTime(s.start_time)} – ${fmtTime(s.end_time)} · Sanctuary 1</div><div class="muted">${esc(/organ practice/i.test(s.purpose||'')?'S1 Practice':s.purpose)}</div></div><span class="badge">CHMS confirmed</span></div>${grid(s.resource_id,s.booking_date,slots(s.start_time,s.end_time,30),s.id)}</article>`).join(''):'<div class="card empty">No confirmed S1 Practice sessions are currently available.</div>';root.querySelectorAll('.slot.available,.slot.selected').forEach(b=>b.onclick=()=>{select(b.dataset.rid,b.dataset.date,b.dataset.session||null,b.dataset.slot);renderOrgan()});renderSelection('organSelection',true);}
function calendarOverview(name,weekStart){const r=resource(name);if(!r)return '';const days=Array.from({length:7},(_,i)=>addDays(weekStart,i));return `<div class="week-nav"><button class="secondary" id="roomWeekPrev">‹</button><strong>${fmtShortDate(days[0])} – ${fmtShortDate(days[6])}</strong><button class="secondary" id="roomWeekNext">›</button></div><div class="calendar-grid">${days.map(d=>{const rows=state.bookings.filter(b=>b.resource_id===r.id&&b.booking_date===d);const ranges=groupRanges(rows,r.slot_minutes),selected=d===state.date;return `<button class="calendar-day ${selected?'selected-day':''}" data-calendar-date="${d}"><b>${fmtShortDate(d)}</b>${ranges.length?ranges.slice(0,4).map(x=>`<span>${fmtTime(x.start)}–${fmtTime(x.end)}</span>`).join(''):'<span class="muted">No bookings</span>'}${ranges.length>4?`<small>+${ranges.length-4} more</small>`:''}</button>`}).join('')}</div>`;}
function renderRoom(){const r=resource(state.roomName);if(!r)return;$('roomTitle').textContent=r.name;$('roomSubtitle').textContent=`${r.slot_minutes}-minute slots · 8:00 AM–10:00 PM · bookings are immediately confirmed`;$('roomDate').value=state.date;$('roomCalendar').innerHTML=calendarOverview(state.roomName,state.roomWeek);$('roomDay').innerHTML=`<div class="card"><div class="row"><div><h2>${fmtDate(state.date)}</h2><div class="muted">${r.slot_minutes}-minute slots · 8:00 AM–10:00 PM · no approval required</div></div><span class="badge">Immediate confirmation</span></div>${grid(r.id,state.date,slots('08:00','22:00',r.slot_minutes))}</div>`;$('roomCalendar').querySelectorAll('[data-calendar-date]').forEach(b=>b.onclick=()=>{state.date=b.dataset.calendarDate;renderRoom()});$('roomWeekPrev').onclick=()=>{state.roomWeek=addDays(state.roomWeek,-7);renderRoom()};$('roomWeekNext').onclick=()=>{state.roomWeek=addDays(state.roomWeek,7);renderRoom()};$('roomDay').querySelectorAll('.slot.available,.slot.selected').forEach(b=>b.onclick=()=>{selectRoom(b.dataset.rid,b.dataset.date,b.dataset.slot);renderRoom()});renderSelection('roomSelection',false);}
function populateRoomSelectors(){const opts=state.resources.filter(r=>r.type==='internal');$('roomSelect').innerHTML=opts.map(r=>`<option value="${esc(r.name)}">${esc(r.name)}</option>`).join('');if(opts.some(r=>r.name===state.roomName))$('roomSelect').value=state.roomName;else state.roomName=opts[0]?.name||'';const dash=$('dashboardRoom');if(dash){const chosen=dash.value||'all';dash.innerHTML='<option value="all">All rooms</option><option value="organ">S1 Practice</option>'+opts.map(r=>`<option value="${esc(r.name)}">${esc(r.name)}</option>`).join('');dash.value=[...dash.options].some(o=>o.value===chosen)?chosen:'all';}}
async function loadDashboard(){const first=monthStart(state.dashboardMonth),last=addDays(addMonths(first,1),-1);const {data,error}=await sb.from('bookings').select('booking_date,slot_start,purpose,user_id,status,resource_id,resources(name,slot_minutes),profiles(display_name)').eq('status','active').gte('booking_date',first).lte('booking_date',last).order('booking_date').order('slot_start');if(error){toast(error.message);return}state.dashboardBookings=data||[];renderDashboard();}
function renderDashboard(){const filter=$('dashboardRoom').value||'all';const description=$('dashboardDescription');if(description)description.textContent=filter==='all'?'Monthly Overview of All Bookings':filter==='organ'?'Monthly Overview of S1 Practice Bookings':`Monthly Overview of ${filter} Bookings`;const first=monthStart(state.dashboardMonth),d0=new Date(`${first}T00:00:00`),daysIn=new Date(d0.getFullYear(),d0.getMonth()+1,0).getDate(),start=(d0.getDay()+6)%7;const cells=[];for(let i=0;i<start;i++)cells.push('<div class="month-cell empty-day"></div>');for(let day=1;day<=daysIn;day++){const date=`${first.slice(0,7)}-${String(day).padStart(2,'0')}`;const rows=state.dashboardBookings.filter(b=>b.booking_date===date&&(filter==='all'||(filter==='organ'?/organ practice/i.test(b.purpose||''):b.resources?.name===filter)));const grouped=rows.reduce((a,b)=>{(a[b.resource_id]??=[]).push(b);return a},{});const items=Object.values(grouped).flatMap(rs=>groupRanges(rs,Number(rs[0]?.resources?.slot_minutes||30)).map(x=>({resource:rs[0].resources?.name||'',purpose:rs[0].purpose||'',start:x.start,end:x.end,user:rs[0].profiles?.display_name||'Unknown'})));cells.push(`<div class="month-cell"><b>${day}</b>${items.length?items.slice(0,5).map(x=>`<div class="month-booking ${/organ practice/i.test(x.purpose)?'booking-organ':/guest room/i.test(x.resource)?'booking-guest':'booking-resource'}"><strong>${esc(/organ practice/i.test(x.purpose)?'S1 Practice':x.resource)}</strong><br>${fmtTime(x.start)}–${fmtTime(x.end)}<br><span>${esc(x.user)}</span></div>`).join(''):'<span class="muted">No bookings</span>'}${items.length>5?`<small>+${items.length-5} more</small>`:''}</div>`)}$('dashboardCalendar').innerHTML=`<div class="month-nav"><button class="secondary" id="dashPrev">‹</button><h2>${fmtMonth(first)}</h2><button class="secondary" id="dashNext">›</button></div><div class="month-weekdays">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(x=>`<b>${x}</b>`).join('')}</div><div class="month-grid">${cells.join('')}</div>`;$('dashPrev').onclick=async()=>{state.dashboardMonth=addMonths(state.dashboardMonth,-1);await loadDashboard()};$('dashNext').onclick=async()=>{state.dashboardMonth=addMonths(state.dashboardMonth,1);await loadDashboard()};}
function renderMine(){
 const mine=state.bookings.filter(b=>b.user_id===state.user?.id).sort((a,b)=>a.booking_date.localeCompare(b.booking_date)||String(a.resource_name).localeCompare(String(b.resource_name))||a.slot_start.localeCompare(b.slot_start));
 const byDayRoom=new Map();for(const b of mine){const key=`${b.booking_date}|${b.resource_id}`;if(!byDayRoom.has(key))byDayRoom.set(key,[]);byDayRoom.get(key).push(b)}
 const ranges=[];for(const rows of byDayRoom.values()){
  const step=Number(rows[0].resource_slot_minutes||30),byTime=new Map();
  for(const row of rows){const t=row.slot_start.slice(0,5);if(!byTime.has(t))byTime.set(t,[]);byTime.get(t).push(row)}
  const times=[...byTime.keys()].sort((a,b)=>mins(a)-mins(b));let chain=[];
  const flush=()=>{if(!chain.length)return;const allRows=chain.flatMap(t=>byTime.get(t));const groupIds=[...new Set(allRows.map(x=>x.booking_group_id).filter(Boolean))];ranges.push({rows:allRows,times:[...chain],start:chain[0],end:tm(mins(chain[chain.length-1])+step),step,groupIds,resourceName:allRows[0].resource_name,date:allRows[0].booking_date,purpose:allRows[0].purpose||''});chain=[]};
  for(const t of times){if(chain.length&&mins(t)!==mins(chain[chain.length-1])+step)flush();chain.push(t)}flush();
 }
 state.cancelActions={};let actionIndex=0;
 $('myBookings').innerHTML=ranges.length?ranges.map(r=>{const together=r.times.length>1&&r.groupIds.length===1;const adjacent=r.times.length>1&&r.groupIds.length>1;const idsForTime=t=>r.rows.filter(x=>x.slot_start.slice(0,5)===t).map(x=>x.id);const slotsHtml=r.times.map(t=>{const token=`cancel-${actionIndex++}`;state.cancelActions[token]=idsForTime(t);return `<div class="booking-slot-line"><span>${fmtTime(t)} – ${fmtTime(tm(mins(t)+r.step))}</span><button type="button" class="secondary small-action" data-cancel-action="${token}">Cancel this slot</button></div>`}).join('');const wholeToken=`cancel-${actionIndex++}`;state.cancelActions[wholeToken]=r.rows.map(x=>x.id);return `<article class="card my-booking-card"><div class="my-booking-heading"><div><strong>${esc(r.resourceName)}</strong><div>${fmtDate(r.date)}</div><div class="booking-range">${fmtTime(r.start)} – ${fmtTime(r.end)}</div><div class="muted">${esc(r.purpose)}</div></div>${together?'<span class="badge linked-badge">Booked together</span>':adjacent?'<span class="badge adjacent-badge">Adjacent bookings</span>':''}</div>${r.times.length>1?`<details class="booking-range-details"><summary>View ${r.times.length} individual slots</summary>${slotsHtml}</details>`:''}<div class="booking-actions">${r.times.length===1?slotsHtml:''}${r.times.length>1?`<button type="button" class="secondary" data-cancel-range="true" data-cancel-action="${wholeToken}">Cancel entire range (${r.times.length} slots)</button>`:''}</div></article>`}).join(''):'<div class="card empty">You have no active bookings.</div>';
 $('myBookings').querySelectorAll('[data-cancel-action]').forEach(btn=>btn.onclick=async()=>{const ids=state.cancelActions[btn.dataset.cancelAction]||[];if(!ids.length)return;const isRange=btn.hasAttribute('data-cancel-range');const message=isRange?`Cancel the entire displayed range (${ids.length} booking records)?`:'Cancel this slot?';if(!confirm(message))return;btn.disabled=true;const {data,error}=await sb.rpc('cancel_my_booking_slots',{p_booking_ids:ids});if(error){btn.disabled=false;toast('Could not cancel booking: '+error.message);return}const groupIds=[...new Set(state.bookings.filter(x=>ids.includes(x.id)).map(x=>x.booking_group_id).filter(Boolean))];let emailMessage='';if(groupIds.length){const email=await sendBookingEmail(groupIds,'cancelled');if(email.error)emailMessage=' The cancellation email could not be sent.'}toast(`Cancelled ${Number(data)||ids.length} slot(s).`+emailMessage);await load()});
}
function renderSelection(id,fixed){const el=$(id);if(!fixed){const entries=Object.entries(state.roomSelections).filter(([d,v])=>v.slots.length).sort(([a],[b])=>a.localeCompare(b));if(!entries.length){el.classList.add('hidden');el.innerHTML='';return}const total=entries.reduce((n,[,v])=>n+v.slots.length,0);el.classList.remove('hidden');el.innerHTML=`<span><b>${total} slot(s) across ${entries.length} day(s)</b><br>${entries.map(([d,v])=>`${fmtDate(d)}: ${v.slots.map(fmtTime).join(', ')}`).join('<br>')}</span><button>Reserve selected</button>`;el.querySelector('button').onclick=()=>openDialog(false,{multi:entries.map(([date,v])=>({date,resourceId:v.resourceId,slots:[...v.slots],sessionId:null})),resourceId:entries[0][1].resourceId});return}if(!state.selection?.slots.length){el.classList.add('hidden');el.innerHTML='';return}el.classList.remove('hidden');el.innerHTML=`<span><b>${state.selection.slots.length} slot(s)</b> · ${state.selection.slots.map(fmtTime).join(', ')}</span><button>Reserve selected</button>`;el.querySelector('button').onclick=()=>openDialog(fixed)}
function selectRoom(rid,date,slot){const current=state.roomSelections[date];if(!current||current.resourceId!==rid)state.roomSelections[date]={resourceId:rid,slots:[slot]};else{const i=current.slots.indexOf(slot);i>=0?current.slots.splice(i,1):current.slots.push(slot);current.slots.sort();if(!current.slots.length)delete state.roomSelections[date]}}
function select(rid,date,sessionId,slot){const key=state.selection&&state.selection.resourceId===rid&&state.selection.date===date&&(state.selection.sessionId||null)===(sessionId||null);if(!key)state.selection={resourceId:rid,date,sessionId:sessionId||null,slots:[slot]};else{const i=state.selection.slots.indexOf(slot);i>=0?state.selection.slots.splice(i,1):state.selection.slots.push(slot);state.selection.slots.sort();if(!state.selection.slots.length)state.selection=null}}
function openDialog(fixed,override=null){const s=override||state.selection,r=state.resources.find(x=>x.id===s.resourceId);state.pending={...s,fixed};$('dialogTitle').textContent=fixed?'Reserve S1 Practice':`Book ${r?.name||'Room'}`;$('dialogSlots').textContent=s.multi?s.multi.map(d=>`${fmtDate(d.date)} · ${d.slots.map(fmtTime).join(', ')}`).join('\n'): `${fmtDate(s.date)} · ${s.slots.map(fmtTime).join(', ')}`;$('purposeLabel').classList.toggle('hidden',fixed);$('purposeInput').value='';$('bookingDialog').showModal()}
async function sendBookingEmail(groupIds,action){const ids=Array.isArray(groupIds)?groupIds:[groupIds];return await sb.functions.invoke('booking-email',{body:{booking_group_ids:ids,action}})}
async function submit(e){e.preventDefault();if(state.submitting)return;const p=state.pending;if(!p)return;const purpose=p.fixed?'FBPC Organ Practice':$('purposeInput').value.trim();if(!purpose){toast('Please enter a purpose.');return}const rawRequests=p.multi||[{date:p.date,resourceId:p.resourceId,slots:p.slots,sessionId:p.sessionId}];const requests=rawRequests.map(day=>({...day,slots:[...new Set(day.slots||[])].sort()})).filter(day=>day.slots.length);if(!requests.length){toast('Select at least one slot.');return}state.submitting=true;const confirmBtn=$('bookingForm').querySelector('button[type="submit"]')||$('bookingForm').querySelector('.dialog-actions button:last-child');if(confirmBtn){confirmBtn.disabled=true;confirmBtn.textContent='Booking…'}$('bookingDialog').close();try{const allGroupIds=[];let succeeded=0,failed=[];for(const day of requests){const {data,error}=await sb.rpc('book_slots',{p_resource_id:day.resourceId,p_booking_date:day.date,p_slots:day.slots,p_purpose:purpose,p_practice_session_id:day.sessionId||null});if(error){failed.push(`${day.date}: ${error.message}`);continue}succeeded++;for(const row of (data||[]))if(row.booking_group_id)allGroupIds.push(row.booking_group_id)}const groupIds=[...new Set(allGroupIds)];let emailMessage='';if(groupIds.length){const email=await sendBookingEmail(groupIds,'confirmed');if(email.error)emailMessage=' Some confirmation emails could not be sent.'}if(p.multi)state.roomSelections={};else state.selection=null;if(failed.length)toast(`${succeeded} day(s) booked; ${failed.length} day(s) failed. ${failed.join(' | ')}`+emailMessage);else toast(`Booking confirmed for ${succeeded} day(s).`+emailMessage);state.pending=null;await load()}finally{state.submitting=false;if(confirmBtn){confirmBtn.disabled=false;confirmBtn.textContent='Confirm booking'}}}
function schedulerStatus(data){if(!data.enabled)return {label:'Disabled',detail:'Automatic sync is disabled.',bad:false};if(!data.last_scheduled_at)return {label:'Not detected',detail:'The scheduler has not reached the Edge Function yet.',bad:true};const age=(Date.now()-new Date(data.last_scheduled_at).getTime())/60000;const bad=age>Math.max(30,Number(data.interval_minutes||60)*2.5);return {label:bad?'Needs attention':'Running',detail:`Last scheduler run: ${new Date(data.last_scheduled_at).toLocaleString('en-SG',{timeZone:'Asia/Singapore'})}`,bad}}
async function loadRecipients(){const [{data:s},{data:r}]=await Promise.all([sb.from('notification_settings').select('notify_all_admins').eq('id',true).single(),sb.from('notification_recipients').select('id,email,label,active').order('email')]);$('notifyAllAdmins').checked=s?.notify_all_admins!==false;$('recipientList').innerHTML=(r||[]).map(x=>`<div class="recipient-row"><span><b>${esc(x.label||x.email)}</b><small>${esc(x.email)}</small></span><button class="secondary" data-recipient-delete="${x.id}">Remove</button></div>`).join('')||'<p class="muted">No additional recipients.</p>';$('recipientList').querySelectorAll('[data-recipient-delete]').forEach(b=>b.onclick=async()=>{const {error}=await sb.from('notification_recipients').delete().eq('id',b.dataset.recipientDelete);if(error)toast(error.message);else{toast('Recipient removed.');await loadRecipients();await loadUserManagement()}})}
async function loadUserManagement(){const root=$('userManagement');if(!root)return;const {data,error}=await sb.from('profiles').select('id,email,display_name,role').order('email');if(error){root.textContent='Could not load users: '+error.message;return}root.innerHTML=(data||[]).map(p=>`<div class="user-admin-row" data-user-row="${p.id}"><div class="user-admin-fields"><label>Email<input value="${esc(p.email||'')}" disabled></label><label>Display name<input data-display-name value="${esc(p.display_name||'')}"></label><label>Role<select data-user-role><option value="user" ${p.role==='user'?'selected':''}>User</option><option value="pianist" ${p.role==='pianist'?'selected':''}>Pianist</option><option value="admin" ${p.role==='admin'?'selected':''}>Admin</option></select></label><button type="button" data-save-user>Save profile</button><label class="admin-temp-password-label">Temporary password<input data-temp-password type="password" autocomplete="new-password" minlength="10" placeholder="At least 10 characters"></label><button type="button" class="secondary" data-set-user-password>Set password</button></div></div>`).join('')||'<p class="muted">No users found.</p>';root.querySelectorAll('[data-save-user]').forEach(btn=>btn.onclick=async()=>{const row=btn.closest('[data-user-row]'),id=row.dataset.userRow,display_name=row.querySelector('[data-display-name]').value.trim(),role=row.querySelector('[data-user-role]').value;if(!display_name){toast('Display name cannot be empty.');return}const {error}=await sb.rpc('admin_update_user_profile',{p_user_id:id,p_display_name:display_name,p_role:role});if(error){toast('Could not update user: '+error.message);return}toast('User profile updated.');if(id===state.user.id){const {data}=await sb.from('profiles').select('*').eq('id',id).single();if(data){state.profile=data;$('currentUser').textContent=data.display_name;applyRoleAccess()}}await load();await loadUserManagement()});
 root.querySelectorAll('[data-set-user-password]').forEach(btn=>btn.onclick=async()=>{const row=btn.closest('[data-user-row]'),id=row.dataset.userRow,pw=row.querySelector('[data-temp-password]').value;if(pw.length<10){toast('Temporary password must be at least 10 characters.');return}if(!confirm('Set a temporary password for this account? Share it with the user through a secure channel and ask them to change it after signing in.'))return;btn.disabled=true;try{const {data,error}=await sb.functions.invoke('admin-set-user-password',{body:{user_id:id,password:pw}});if(error)throw error;row.querySelector('[data-temp-password]').value='';toast('Temporary password set. Share it securely with the user.')}catch(e){toast('Could not set password: '+(e.message||String(e)))}finally{btn.disabled=false}})}

function passwordRedirectUrl(){return new URL('set-password.html',window.location.href).href}
function renderAccount(){if(!state.user)return;$('accountDisplayName').textContent=state.profile?.display_name||'—';$('accountEmail').textContent=state.user.email||'—';}
$('changePasswordForm').onsubmit=async e=>{e.preventDefault();const current=$('currentAccountPassword').value,newPw=$('newAccountPassword').value,confirmPw=$('confirmAccountPassword').value,msg=$('changePasswordMessage');msg.classList.remove('hidden');if(newPw.length<10){msg.textContent='Choose a password with at least 10 characters.';return}if(newPw!==confirmPw){msg.textContent='The new passwords do not match.';return}const btn=$('changePasswordBtn');btn.disabled=true;msg.textContent='Verifying current password…';try{const {error:reauthError}=await sb.auth.signInWithPassword({email:state.user.email,password:current});if(reauthError)throw new Error('Current password is incorrect.');const {error}=await sb.auth.updateUser({password:newPw});if(error)throw error;msg.textContent='Password changed successfully.';$('changePasswordForm').reset()}catch(err){msg.textContent='Could not change password: '+(err.message||String(err))}finally{btn.disabled=false}};
function applyRoleAccess(){const role=state.profile?.role||'user';const allowed=role==='admin'?['dashboard','organ','rooms','zion','mine','account','admin']:role==='pianist'?['dashboard','rooms','mine','organ','account']:['dashboard','rooms','mine','account'];document.querySelectorAll('[data-tab]').forEach(b=>{const name=b.dataset.tab;b.classList.toggle('hidden',!allowed.includes(name))});if(!allowed.includes(document.querySelector('[data-tab].active')?.dataset.tab)){tab(allowed[0])}}
async function admin(){
 if(state.profile?.role!=='admin')return;
 $('adminTab').classList.remove('hidden');
 // Load each administration panel independently. A sync-settings error must not
 // prevent User Management from loading.
 try {
  const {data,error}=await sb.from('sync_settings').select('*').eq('id',true).single();
  if(error)throw error;
  const sched=schedulerStatus(data);
  $('adminHealth').innerHTML=`<div class="row"><div><b>CHMS sync</b><div class="muted">${data.last_error?'Needs attention':'Healthy'}</div></div><span class="badge">${data.enabled?'Every '+data.interval_minutes+' min':'Disabled'}</span></div><p>Last successful: ${data.last_success_at?new Date(data.last_success_at).toLocaleString('en-SG',{timeZone:'Asia/Singapore'}):'Never'}</p><p>Last attempt: ${data.last_attempt_at?new Date(data.last_attempt_at).toLocaleString('en-SG',{timeZone:'Asia/Singapore'}):'Never'}</p><div class="scheduler-health ${sched.bad?'bad':''}"><b>Automatic scheduler: ${sched.label}</b><div class="muted">${sched.detail}</div></div><label>Interval (minutes)<input id="interval" type="number" min="15" step="15" value="${data.interval_minutes}"></label><button id="saveInterval">Save</button>${data.last_error?`<div class="notice">${esc(data.last_error)}</div>`:''}`;
  $('saveInterval').onclick=async()=>{const n=Number($('interval').value);if(!Number.isInteger(n)||n<15){toast('Use a whole number of minutes, at least 15.');return}const {error}=await sb.from('sync_settings').update({interval_minutes:n,updated_at:new Date().toISOString()}).eq('id',true);if(error)toast(error.message);else{toast('Saved.');admin()}};
 } catch(err) {
  $('adminHealth').innerHTML=`<div class="notice">Could not load CHMS sync settings: ${esc(err.message||String(err))}. User Management and notification settings will still be loaded.</div>`;
 }
 try { await loadRecipients(); } catch(err) { $('recipientList').textContent='Could not load notification recipients: '+(err.message||String(err)); }
 try { await loadUserManagement(); } catch(err) { $('userManagement').textContent='Could not load users: '+(err.message||String(err)); }
}

let showFailedZionRequests = false;
function renderMyZionRequests(requests, calendarRows){
 const root=$('zionMyRequests'); if(!root)return;
 if(!requests?.length){root.innerHTML='<div class="empty">You have not submitted any Zion bookings yet.</div>';return;}
 const matches=(req)=>calendarRows.find(b=>
  b.resource_id===req.resource_id && b.booking_date===req.booking_date &&
  String(b.start_time).slice(0,5)===String(req.start_time).slice(0,5) &&
  String(b.end_time).slice(0,5)===String(req.end_time).slice(0,5) &&
  String(b.purpose||'').trim().toLowerCase()===String(req.purpose||'').trim().toLowerCase()
 );
 const failed=requests.filter(req=>req.status==='submission_failed'&&!matches(req));
 const active=requests.filter(req=>!failed.includes(req));
 const card=req=>{
  const found=matches(req);
  const statusLabel=req.status==='approved'?'Approved':req.status==='rejected'?'Rejected':
   req.status==='cancelled'?'Cancelled':req.status==='submission_failed'?'Submission failed':
   found?'Found in Zion calendar':'Awaiting calendar verification';
  const cls=found?'zion-verified':req.status==='submission_failed'?'zion-cancelled':'';
  return `<article class="card zion-request"><div class="row"><div><h3>${esc(req.resources?.name||'Zion room')}</h3>
   <div><b>${fmtDate(req.booking_date)}</b> · ${fmtTime(req.start_time)} – ${fmtTime(req.end_time)}</div>
   <div class="muted">${esc(req.purpose||'')}</div>
   ${req.batch_id?'<div class="muted small">Part of a weekly booking batch · independently tracked</div>':''}
   <div class="muted small">Submitted ${req.submitted_at?new Date(req.submitted_at).toLocaleString('en-SG',{timeZone:'Asia/Singapore'}):'—'}</div>
   ${found?'<div class="muted small">A matching booking is present in the latest calendar data.</div>':''}
   ${req.status==='submission_failed'&&req.last_error?`<details class="zion-failure-detail"><summary>View failure reason</summary><p>${esc(req.last_error)}</p></details>`:''}
   ${state.profile?.role==='admin'&&['submitted','approved'].includes(req.status)?`<details class="zion-admin-cancel"><summary>Cancel this booking</summary><form class="zion-cancel-form" data-request-id="${esc(req.id)}"><label>Reason for cancellation (required, max 255 characters)<textarea name="reason" maxlength="255" required placeholder="e.g. Booking no longer required"></textarea></label><button class="danger" type="submit">Cancel / verify in Zion</button><span class="muted small zion-cancel-result"></span></form></details>`:''}
   ${req.status==='cancelled'?`<div class="muted small">Cancelled ${req.cancelled_at?new Date(req.cancelled_at).toLocaleString('en-SG',{timeZone:'Asia/Singapore'}):''}${req.cancellation_source?` · ${esc(req.cancellation_source==='faith_bp_admin'?'By Faith BP administrator':'Cancelled in Zion')}`:''}</div>${req.cancellation_reason?`<div class="muted small">Reason: ${esc(req.cancellation_reason)}</div>`:''}`:''}
   ${req.cancellation_error?`<div class="notice small">Cancellation needs attention: ${esc(req.cancellation_error)}</div>`:''}
   </div><span class="badge ${cls}">${esc(statusLabel)}</span></div></article>`;
 };
 root.innerHTML=(active.length?active.map(card).join(''):'<div class="empty">No active or verified submissions.</div>')+
  (failed.length?`<div class="zion-failed-toggle"><button id="toggleFailedZion" class="secondary" type="button" aria-expanded="${showFailedZionRequests}">${showFailedZionRequests?'Hide':'Show'} failed submissions (${failed.length})</button></div>${showFailedZionRequests?`<div class="zion-failed-list">${failed.map(card).join('')}</div>`:''}`:'');
 const toggle=$('toggleFailedZion');
 if(toggle)toggle.onclick=()=>{showFailedZionRequests=!showFailedZionRequests;renderMyZionRequests(requests,calendarRows);};
 root.querySelectorAll('.zion-cancel-form').forEach(form=>form.addEventListener('submit',async e=>{
  e.preventDefault();
  const reason=form.querySelector('[name="reason"]').value.trim();
  const result=form.querySelector('.zion-cancel-result');
  const button=form.querySelector('button[type="submit"]');
  if(!reason||reason.length>255){result.textContent='Please enter a reason of 1–255 characters.';return;}
  if(!confirm('Check or cancel this individual Zion booking in Zion? If it is already cancelled there, Faith BP will record that. Other dates in the same weekly batch will not be affected.'))return;
  button.disabled=true;result.textContent='Submitting cancellation to Zion…';
  try{
   const {data,error}=await sb.functions.invoke('zion-booking-cancel',{body:{request_id:form.dataset.requestId,reason}});
   if(error)throw error;
   if(!data?.ok)throw new Error(data?.error||'Zion cancellation could not be verified.');
   toast('Booking cancelled successfully in Zion.');
   await loadMyZionRequests();
  }catch(err){result.textContent=err.message||String(err);button.disabled=false;}
 }));
}
async function loadMyZionRequests(){
 const root=$('zionMyRequests'); if(!root)return;
 root.innerHTML='<p class="muted">Checking your submissions against the latest Zion calendar sync…</p>';
 const {data:requests,error}=await sb.from('zion_booking_requests')
  .select('*,resources(name)').order('created_at',{ascending:false}).limit(50);
 if(error){root.innerHTML=`<div class="notice">Could not load your submissions: ${esc(error.message)}</div>`;return;}
 const ids=[...new Set((requests||[]).map(r=>r.resource_id))];
 let calendarRows=[];
 if(ids.length){
  const {data,error:calendarError}=await sb.from('zion_bookings').select('resource_id,booking_date,start_time,end_time,purpose,status')
   .in('resource_id',ids).gte('booking_date',(requests||[]).reduce((a,r)=>r.booking_date<a?r.booking_date:a,'9999-12-31'))
   .lte('booking_date',(requests||[]).reduce((a,r)=>r.booking_date>a?r.booking_date:a,'0000-01-01'));
  if(calendarError){root.innerHTML=`<div class="notice">Your submissions loaded, but calendar verification failed: ${esc(calendarError.message)}</div>`;return;}
  calendarRows=data||[];
 }
 renderMyZionRequests(requests||[],calendarRows);
}
async function loadZionBookings(){
 await loadMyZionRequests();
 const from=$('zionFrom').value||localDate(new Date()),to=$('zionTo').value||addDays(from,30);
 let q=sb.from('zion_bookings').select('*,resources(name)').gte('booking_date',from).lte('booking_date',to).order('booking_date').order('start_time');
 const room=$('zionRoomFilter').value,status=$('zionStatus').value;
 if(room!=='all')q=q.eq('resource_id',room);if(status!=='all')q=q.eq('status',status);
 const {data,error}=await q;if(error){$('zionBookings').innerHTML=`<div class="notice">Could not load Zion bookings: ${esc(error.message)}</div>`;return}
 state.zionBookings=data||[];renderZionBookings();
 const {data:sync}=await sb.from('sync_settings').select('last_success_at,last_error,last_summary').eq('id',true).single();
 $('zionSyncInfo').textContent=sync?.last_error?`Last sync issue: ${sync.last_error}`:`Last successful sync: ${sync?.last_success_at?new Date(sync.last_success_at).toLocaleString('en-SG',{timeZone:'Asia/Singapore'}):'Not yet recorded'}`;
}
function renderZionBookings(){const root=$('zionBookings');const rows=state.zionBookings;if(!rows.length){root.innerHTML='<div class="card empty">No Zion bookings found for the selected filters and dates.</div>';return}
 root.innerHTML=rows.map(b=>`<article class="card zion-booking"><div class="row"><div><h2>${esc(b.resources?.name||'Zion room')}</h2><div><b>${fmtDate(b.booking_date)}</b> · ${fmtTime(b.start_time)} – ${fmtTime(b.end_time)}</div><div class="muted">${esc(b.purpose||'Zion room booking')}</div>${b.owner_name?`<div class="muted">Booked by ${esc(b.owner_name)}</div>`:''}</div><span class="badge ${b.status==='cancelled'?'zion-cancelled':''}">${esc(b.status)}</span></div></article>`).join('');}
function populateZionRoomFilter(){const el=$('zionRoomFilter');if(!el)return;const chosen=el.value||'all';el.innerHTML='<option value="all">All 19 rooms</option>'+state.resources.filter(r=>r.type==='chms').sort((a,b)=>a.name.localeCompare(b.name)).map(r=>`<option value="${r.id}">${esc(r.name)}</option>`).join('');el.value=[...el.options].some(o=>o.value===chosen)?chosen:'all';}
function renderAll(){renderOrgan();renderRoom();renderMine()}
function tab(name){const role=state.profile?.role||'user';const allowed=role==='admin'?['dashboard','organ','rooms','zion','mine','account','admin']:role==='pianist'?['dashboard','rooms','mine','organ','account']:['dashboard','rooms','mine','account'];if(!allowed.includes(name))return;for(const x of document.querySelectorAll('[data-tab]'))x.classList.toggle('active',x.dataset.tab===name);for(const x of ['dashboard','organ','rooms','zion','mine','account','admin'])$(x+'View').classList.toggle('hidden',x!==name);if(name==='zion')loadZionBookings();if(name==='dashboard')loadDashboard();if(name==='account')renderAccount();if(name==='admin')admin()}
$('loginResetLink').onclick=async e=>{e.preventDefault();const email=$('email').value.trim(),msg=$('loginResetMessage'),link=$('loginResetLink');msg.classList.remove('hidden');if(!email){msg.textContent='Enter your email address above first, then click Reset Password.';$('email').focus();return}link.setAttribute('aria-disabled','true');msg.textContent='Sending password-reset email…';try{const {error}=await sb.auth.resetPasswordForEmail(email,{redirectTo:passwordRedirectUrl()});if(error)throw error;msg.textContent='If an account exists for that address, a password-reset link has been sent. Check your inbox and spam folder.'}catch(err){msg.textContent='Could not send reset email: '+(err.message||String(err))}finally{link.removeAttribute('aria-disabled')}};
$('loginForm').onsubmit=async e=>{e.preventDefault();const {data,error}=await sb.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});if(error){$('loginMessage').textContent=error.message;return}await init(data.user)};
async function init(user){try{state.user=user;const {data,error}=await sb.from('profiles').select('*').eq('id',user.id).single();if(error)throw new Error('Loading your profile failed: '+error.message);state.profile=data;$('zionFrom').value=localDate(new Date());$('zionTo').value=addDays(localDate(new Date()),30);renderAccount();$('loginView').classList.add('hidden');$('appView').classList.remove('hidden');$('userArea').classList.remove('hidden');$('logoutBtn').classList.remove('hidden');$('currentUser').textContent=data.display_name||user.email||'User';applyRoleAccess();try{await initZionSubmitForm();initZionWeeklyForm()}catch(e){$('zionSubmitMessage').textContent='Could not initialise Zion room list: '+(e.message||e)}try{await load()}catch(e){showAppError(e)}try{await admin()}catch(e){showAppError(new Error('Admin panel failed to load: '+(e.message||e)))}}catch(e){$('loginMessage').textContent=e.message||String(e);$('loginView').classList.remove('hidden');console.error(e)}}
function showAppError(e){const msg=e?.message||String(e);console.error('Faith BP Church app:',e);const el=$('appStatus');if(el){el.textContent='The app could not load all data: '+msg;el.classList.remove('hidden')}toast('App error: '+msg)}
$('logoutBtn').onclick=async()=>{await sb.auth.signOut();location.reload()};
$('bookingForm').onsubmit=submit;$('dialogCancel').onclick=()=>$('bookingDialog').close();$('refreshBtn').onclick=load;$('roomDate').onchange=e=>{state.date=e.target.value;state.roomWeek=e.target.value;renderRoom()};$('roomSelect').onchange=e=>{state.roomName=e.target.value;state.selection=null;state.roomSelections={};renderRoom()};$('dashboardRoom').onchange=renderDashboard;$('zionRefresh').onclick=loadZionBookings;$('zionRequestsRefresh').onclick=loadMyZionRequests;
function populateZionEndTimes(){
 const startValue=$('zionSubmitStart')?.value||'';
 const end=$('zionSubmitEnd');
 if(!end)return;
 const opts=['<option value="">Select end time…</option>'];
 if(startValue){
  const [h,m]=startValue.split(':').map(Number);
  const startMinutes=h*60+m;
  // The final permitted booking start is 9:30 PM; bookings may finish by 10:00 PM.
  for(let t=startMinutes+30;t<=21*60+30;t+=30){
   const hh=String(Math.floor(t/60)).padStart(2,'0'),mm=String(t%60).padStart(2,'0');
   const hour=Number(hh)%12||12,ampm=Number(hh)>=12?'PM':'AM';
   opts.push(`<option value="${hh}:${mm}">${hour}:${mm} ${ampm}</option>`);
  }
 }
 // Always clear the prior selection: it may now be earlier than the new start.
 end.innerHTML=opts.join('');
 end.value='';
}
async function initZionSubmitForm(){
 const sel=$('zionSubmitRoom'); if(!sel)return;
 sel.innerHTML='<option value="">Loading Zion rooms…</option>';
 const {data,error}=await sb.from('resources')
  .select('id,name,chms_room_id')
  .eq('type','chms').eq('active',true).not('chms_room_id','is',null)
  .order('name');
 if(error){
  sel.innerHTML='<option value="">Unable to load rooms</option>';
  $('zionSubmitMessage').textContent='Could not load Zion rooms. '+error.message;
  return;
 }
 if(!data?.length){
  sel.innerHTML='<option value="">No active Zion rooms found</option>';
  $('zionSubmitMessage').textContent='No active Zion rooms were returned. Check that the 19-room resource migration was applied and that authenticated users can read active resources.';
  return;
 }
 sel.innerHTML='<option value="">Select a room…</option>'+data.map(r=>`<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('');
 $('zionSubmitDate').min=localDate(new Date());
 const slotOptions=['<option value="">Select start time…</option>'];
 for(let minutes=9*60;minutes<=21*60;minutes+=30){
  const hh=String(Math.floor(minutes/60)).padStart(2,'0'),mm=String(minutes%60).padStart(2,'0');
  const h=Number(hh)%12||12,ampm=Number(hh)>=12?'PM':'AM';
  slotOptions.push(`<option value="${hh}:${mm}">${h}:${mm} ${ampm}</option>`);
 }
 $('zionSubmitStart').innerHTML=slotOptions.join('');
 $('zionSubmitEnd').innerHTML='<option value="">Select end time…</option>';
 $('zionSubmitStart').addEventListener('change',populateZionEndTimes);
 $('zionSubmitMessage').textContent='';
}

let zionWeeklyPreviewDates=[];
function populateWeeklyEndTimes(){
 const start=$('zionWeeklyStart').value,end=$('zionWeeklyEnd');
 const opts=['<option value="">Select end time…</option>'];
 if(start){
  const [h,m]=start.split(':').map(Number),mins=h*60+m;
  for(let t=mins+30;t<=21*60+30;t+=30){
   const hh=String(Math.floor(t/60)).padStart(2,'0'),mm=String(t%60).padStart(2,'0');
   const hour=Number(hh)%12||12,ampm=Number(hh)>=12?'PM':'AM';
   opts.push(`<option value="${hh}:${mm}">${hour}:${mm} ${ampm}</option>`);
  }
 }
 end.innerHTML=opts.join('');
}
function buildZionWeeklyDates(){
 const from=$('zionWeeklyFrom').value,to=$('zionWeeklyTo').value,weekday=Number($('zionWeeklyDay').value);
 if(!from||!to||to<from)throw new Error('Choose a valid first date and last date.');
 const [y,m,d]=from.split('-').map(Number),cursor=new Date(Date.UTC(y,m-1,d));
 while(cursor.getUTCDay()!==weekday)cursor.setUTCDate(cursor.getUTCDate()+1);
 const dates=[];
 while(true){
  const value=`${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth()+1).padStart(2,'0')}-${String(cursor.getUTCDate()).padStart(2,'0')}`;
  if(value>to)break;
  dates.push(value);
  if(dates.length>12)throw new Error('A batch is limited to 12 weekly bookings. Please split longer series into smaller batches.');
  cursor.setUTCDate(cursor.getUTCDate()+7);
 }
 if(!dates.length)throw new Error('No occurrence of the selected weekday falls within this date range.');
 return dates;
}
let zionWeeklyAvailability=null;
let zionWeeklyCheckBusy=false;
function timeRangeLabel(start,end){return `${fmtTime(start)}–${fmtTime(end)}`;}
async function requestZionAvailability(resourceId,items){
 const {data,error}=await sb.functions.invoke('zion-booking-availability',{body:{resource_id:resourceId,items}});
 if(error)throw error;
 if(!data?.ok)throw new Error(data?.error||'Could not check room availability.');
 return data;
}
function syncFreshnessLabel(data){
 if(data.sync_error)return `Latest calendar sync reported an issue: ${data.sync_error}`;
 if(!data.last_sync_at)return 'No successful calendar sync timestamp is available.';
 return `Based on calendar data last synchronised ${new Date(data.last_sync_at).toLocaleString('en-SG',{timeZone:'Asia/Singapore'})}.`;
}
async function renderZionWeeklyPreview(){
 const preview=$('zionWeeklyPreviewList'),submit=$('zionWeeklySubmit');
 if(zionWeeklyCheckBusy)return;
 try{
  zionWeeklyPreviewDates=buildZionWeeklyDates();
  const resourceId=$('zionWeeklyRoom').value,start=$('zionWeeklyStart').value,end=$('zionWeeklyEnd').value;
  if(!resourceId||!start||!end)throw new Error('Select a room and a valid start and end time before checking availability.');
  zionWeeklyCheckBusy=true;submit.disabled=true;
  preview.textContent='Checking the latest synchronised calendar and other Faith BP requests…';
  const result=await requestZionAvailability(resourceId,zionWeeklyPreviewDates.map(date=>({date,start_time:start,end_time:end})));
  zionWeeklyAvailability=result;
  const available=result.results.filter(r=>r.available);
  const blocked=result.results.filter(r=>!r.available);
  const roomName=$('zionWeeklyRoom').selectedOptions[0]?.textContent||result.resource_name||'Selected room';
  const timeLabel=timeRangeLabel(start,end);
  preview.innerHTML=`<p><b>${zionWeeklyPreviewDates.length} weekly occurrence(s)</b> for ${esc(roomName)}, ${esc(timeLabel)}.</p>
   <p>Purpose: ${esc($('zionWeeklyPurpose').value.trim())}</p>
   <ul>${result.results.map(r=>{
    if(r.available)return `<li><span class="zion-availability-ok">Available</span> — ${fmtDate(r.date)}</li>`;
    const details=r.conflicts.map(c=>`${fmtTime(c.start_time)}–${fmtTime(c.end_time)}${c.purpose?` · ${esc(c.purpose)}`:''} (${c.source==='zion_calendar'?'Zion calendar':'Faith BP request'})`).join('; ');
    return `<li><span class="zion-availability-conflict">Conflict</span> — ${fmtDate(r.date)}: ${details}</li>`;
   }).join('')}</ul>
   <p>${available.length} available · ${blocked.length} conflicting. ${blocked.length?'Conflicting dates will be skipped; the available dates can still be submitted.':'All dates are currently clear.'}</p>
   <p class="zion-availability-note">${esc(syncFreshnessLabel(result))} Availability can change before Zion processes a submission.</p>`;
  submit.disabled=available.length===0;
 }catch(err){
  zionWeeklyAvailability=null;zionWeeklyPreviewDates=[];preview.textContent=err.message||String(err);submit.disabled=true;
 }finally{zionWeeklyCheckBusy=false;}
}
function initZionWeeklyForm(){
 const room=$('zionWeeklyRoom'),single=$('zionSubmitRoom');
 if(!room||!single)return;
 room.innerHTML=single.innerHTML;
 $('zionWeeklyFrom').min=localDate(new Date());
 $('zionWeeklyTo').min=localDate(new Date());
 const startOpts=$('zionSubmitStart').innerHTML;
 $('zionWeeklyStart').innerHTML=startOpts;
 $('zionWeeklyEnd').innerHTML='<option value="">Select end time…</option>';
 $('zionWeeklyStart').addEventListener('change',()=>{populateWeeklyEndTimes();zionWeeklyPreviewDates=[];$('zionWeeklySubmit').disabled=true;});
 $('zionWeeklyPreview').onclick=renderZionWeeklyPreview;
 ['zionWeeklyRoom','zionWeeklyDay','zionWeeklyFrom','zionWeeklyTo','zionWeeklyStart','zionWeeklyEnd','zionWeeklyPurpose','zionWeeklyFeedback','zionWeeklyRemarks'].forEach(id=>{
  const invalidate=()=>{zionWeeklyPreviewDates=[];zionWeeklyAvailability=null;$('zionWeeklySubmit').disabled=true;$('zionWeeklyPreviewList').textContent='Please preview the dates again after changing the booking details.';};
  $(id).addEventListener('change',invalidate);
  if(['zionWeeklyPurpose','zionWeeklyFeedback','zionWeeklyRemarks'].includes(id))$(id).addEventListener('input',invalidate);
 });
}


let zionSingleAvailability=null;
function singleAvailabilityPayload(){
 return {
  resource_id:$('zionSubmitRoom').value,
  items:[{date:$('zionSubmitDate').value,start_time:$('zionSubmitStart').value,end_time:$('zionSubmitEnd').value}]
 };
}
function renderSingleAvailability(result){
 const root=$('zionSubmitAvailability'),row=result.results?.[0];
 if(!row){root.textContent='No availability result was returned.';return;}
 if(row.available){
  root.innerHTML=`<p class="zion-availability-ok">No overlapping bookings were found for this room and time.</p><p class="zion-availability-note">${esc(syncFreshnessLabel(result))} Zion may still reject a booking if availability changes before submission.</p>`;
 }else{
  root.innerHTML=`<p class="zion-availability-conflict">This time overlaps with an existing booking or pending Faith BP request:</p><ul>${row.conflicts.map(c=>`<li>${fmtTime(c.start_time)}–${fmtTime(c.end_time)}${c.purpose?` · ${esc(c.purpose)}`:''} (${c.source==='zion_calendar'?'Zion calendar':'Faith BP request'})</li>`).join('')}</ul><p class="zion-availability-note">${esc(syncFreshnessLabel(result))}</p>`;
 }
}
async function checkSingleAvailability(showToast=false){
 const resourceId=$('zionSubmitRoom').value,date=$('zionSubmitDate').value,start=$('zionSubmitStart').value,end=$('zionSubmitEnd').value;
 if(!resourceId||!date||!start||!end)throw new Error('Select a room, date, start time and end time first.');
 const button=$('zionSubmitCheck');button.disabled=true;
 $('zionSubmitAvailability').textContent='Checking availability…';
 try{
  const result=await requestZionAvailability(resourceId,[{date,start_time:start,end_time:end}]);
  zionSingleAvailability=result;renderSingleAvailability(result);
  if(showToast)toast(result.results[0].available?'No overlapping booking found.':'A booking conflict was found.');
  return result;
 }catch(err){zionSingleAvailability=null;$('zionSubmitAvailability').textContent=err.message||String(err);throw err;}
 finally{button.disabled=false;}
}
$('zionWeeklyForm').onsubmit=async e=>{
 e.preventDefault();
 const btn=$('zionWeeklySubmit'),msg=$('zionWeeklyMessage'),form=$('zionWeeklyForm');
 if(!zionWeeklyPreviewDates.length){msg.textContent='Please preview the dates before submitting.';return;}
 const start=$('zionWeeklyStart').value,end=$('zionWeeklyEnd').value;
 const minutes=v=>{const [h,m]=v.split(':').map(Number);return h*60+m};
 if(!start||!end||minutes(start)<9*60||minutes(start)>21*60||minutes(end)<=minutes(start)||minutes(end)>21*60+30||minutes(start)%30||minutes(end)%30){
  msg.textContent='Choose valid 30-minute start and end times within the permitted booking hours.';return;
 }
 const resourceId=$('zionWeeklyRoom').value,purpose=$('zionWeeklyPurpose').value.trim();
 if(!resourceId||!purpose){msg.textContent='Select a room and enter a booking purpose.';return;}
 const details={resource_id:resourceId,start_time:start,end_time:end,purpose,
  feedback:$('zionWeeklyFeedback').value.trim(),remarks:$('zionWeeklyRemarks').value.trim()};
 btn.disabled=true;
 form.querySelectorAll('input,select,button').forEach(el=>{if(el!==btn)el.disabled=true;});
 msg.textContent='Rechecking availability before submission…';
 try{
  const freshAvailability=await requestZionAvailability(resourceId,zionWeeklyPreviewDates.map(date=>({date,start_time:start,end_time:end})));
  zionWeeklyAvailability=freshAvailability;
  const availableDates=freshAvailability.results.filter(r=>r.available).map(r=>r.date);
  const conflictDates=freshAvailability.results.filter(r=>!r.available);
  if(!availableDates.length)throw new Error('None of the selected dates are currently available. No bookings were submitted.');
  msg.textContent=`${availableDates.length} available; ${conflictDates.length} conflicting date(s) will be skipped. Checking for duplicate requests…`;
  const {data:existing,error:existingErr}=await sb.from('zion_booking_requests')
   .select('booking_date,status').eq('resource_id',resourceId).eq('start_time',start).eq('end_time',end)
   .eq('purpose',purpose).in('status',['submitting','submitted','approved','submission_failed'])
   .in('booking_date',availableDates);
  if(existingErr)throw existingErr;
  if(existing?.length){
   const already=existing.map(r=>`${fmtDate(r.booking_date)} (${r.status})`).join(', ');
   throw new Error(`Some dates already have a Faith BP request: ${already}. Review My Zion submissions before creating another batch.`);
  }
  const batchId=crypto.randomUUID(),results=conflictDates.map(r=>({date:r.date,ok:false,skipped:true,message:'Skipped because an overlapping booking was found.'}));
  for(let index=0;index<availableDates.length;index++){
   const date=availableDates[index];
   msg.textContent=`Submitting available booking ${index+1} of ${availableDates.length}…`;
   try{
    const {data,error}=await sb.functions.invoke('zion-booking-submit',{body:{
     ...details,booking_date:date,client_request_id:crypto.randomUUID(),batch_id:batchId
    }});
    if(error)throw error;
    if(!data?.ok)throw new Error(data?.error||'Zion submission failed.');
    results.push({date,ok:true,message:'Submitted; awaiting approval'});
   }catch(err){results.push({date,ok:false,message:err.message||String(err)});}
   $('zionWeeklyPreviewList').innerHTML=`<p><b>Submission progress: ${index+1}/${availableDates.length}</b></p><ul>${results.map(r=>`<li>${fmtDate(r.date)} — ${r.ok?'Submitted':r.skipped?`Skipped: ${esc(r.message)}`:`Failed: ${esc(r.message)}`}</li>`).join('')}</ul>`;
  }
  const okCount=results.filter(r=>r.ok).length,skippedCount=results.filter(r=>r.skipped).length,failCount=results.filter(r=>!r.ok&&!r.skipped).length;
  msg.textContent=`Batch complete: ${okCount} submitted, ${skippedCount} skipped for conflicts, ${failCount} failed. Each submitted date has its own booking record.`;
  toast(`Weekly batch: ${okCount} submitted, ${skippedCount} skipped, ${failCount} failed.`);
  await loadZionBookings();
 }catch(err){msg.textContent=err.message||String(err);}
 finally{
  form.querySelectorAll('input,select,button').forEach(el=>el.disabled=false);
  btn.disabled=true; // require a fresh preview before another submission
 }
};

$('zionSubmitCheck').onclick=async()=>{
 try{await checkSingleAvailability(true);}catch(_){}
};
['zionSubmitRoom','zionSubmitDate','zionSubmitStart','zionSubmitEnd'].forEach(id=>{
 $(id).addEventListener('change',()=>{zionSingleAvailability=null;$('zionSubmitAvailability').textContent='Booking details changed. Check availability again before submitting.';});
});
$('zionSubmitForm').onsubmit=async e=>{
 e.preventDefault();
 const btn=$('zionSubmitButton'),msg=$('zionSubmitMessage');btn.disabled=true;msg.textContent='Submitting to Zion…';
 const startValue=$('zionSubmitStart').value,endValue=$('zionSubmitEnd').value;
 const toMinutes=value=>{const [h,m]=value.split(':').map(Number);return h*60+m};
 if(!startValue||!endValue||toMinutes(startValue)<9*60||toMinutes(startValue)>21*60||
    toMinutes(endValue)<=toMinutes(startValue)||toMinutes(endValue)>21*60+30||
    toMinutes(startValue)%30!==0||toMinutes(endValue)%30!==0){
  $('zionSubmitMessage').textContent='Please choose a start time from 9:00 AM to 9:00 PM and an end time at least 30 minutes later, no later than 9:30 PM.';
  $('zionSubmitButton').disabled=false;
  return;
 }
 const payload={
  resource_id:$('zionSubmitRoom').value,booking_date:$('zionSubmitDate').value,
  start_time:$('zionSubmitStart').value,end_time:$('zionSubmitEnd').value,
  purpose:$('zionSubmitPurpose').value.trim(),feedback:$('zionSubmitFeedback').value.trim(),
  remarks:$('zionSubmitRemarks').value.trim(),client_request_id:crypto.randomUUID()
 };
 try{
  const availability=await checkSingleAvailability(false);
  if(!availability.results[0].available)throw new Error('This room and time overlap with an existing booking. Please choose another time.');
  const {data,error}=await sb.functions.invoke('zion-booking-submit',{body:payload});
  if(error)throw error;
  if(!data?.ok)throw new Error(data?.error||'Zion submission failed.');
  msg.textContent='Submitted to Zion. Awaiting approval.';
  toast('Booking submitted to Zion; approval is pending.');
  $('zionSubmitForm').reset();await loadZionBookings();
 }catch(err){msg.textContent='Submission failed: '+(err.message||String(err));}
 finally{btn.disabled=false;}
};
$('zionRoomFilter').onchange=loadZionBookings;$('zionFrom').onchange=loadZionBookings;$('zionTo').onchange=loadZionBookings;$('zionStatus').onchange=loadZionBookings;
$('notifyAllAdmins').onchange=async e=>{const {error}=await sb.from('notification_settings').update({notify_all_admins:e.target.checked,updated_at:new Date().toISOString()}).eq('id',true);if(error){toast(error.message);e.target.checked=!e.target.checked}else toast('Notification setting saved.')};
$('addRecipient').onclick=async()=>{const email=$('recipientEmail').value.trim().toLowerCase(),label=$('recipientLabel').value.trim()||null;if(!email.includes('@')){toast('Enter a valid email address.');return}const {error}=await sb.from('notification_recipients').insert({email,label,created_by:state.user.id});if(error)toast(error.message);else{$('recipientEmail').value='';$('recipientLabel').value='';toast('Recipient added.');await loadRecipients()}};
$('syncNowBtn').onclick=async()=>{if(state.syncing)return;state.syncing=true;const btn=$('syncNowBtn');btn.disabled=true;btn.textContent='Syncing…';toast('CHMS sync started…');try{const {data,error}=await sb.functions.invoke('chms-sync',{body:{manual:true}});if(error)throw error;toast(`CHMS sync successful — ${data.summary?.found??0} booking(s) found.`);await load();await admin()}catch(error){toast(`CHMS sync failed: ${error.message||error}`);await admin()}finally{state.syncing=false;btn.disabled=false;btn.textContent='Sync CHMS now'}};
document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>tab(b.dataset.tab));
window.addEventListener('error',e=>showAppError(e.error||new Error(e.message)));window.addEventListener('unhandledrejection',e=>showAppError(e.reason||new Error('Unexpected async error')));
sb.auth.getSession().then(async({data})=>{if(data.session)await init(data.session.user)}).catch(showAppError);
