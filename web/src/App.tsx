import { useRef, useCallback, useEffect, useState, type FormEvent } from 'react';
import { Plus, RefreshCw, ArrowRight, PackageCheck } from 'lucide-react';
import { api, date, isDemo, setCsrf, type Session } from './api';
import { Shell, SignIn, Stat, Badge, Empty, Notice } from './ui';

type Product = {sku:string;name:string;aisle:string;on_hand:number;version:number};
type Line = Product & {quantity:number;picked:number};
type Order = {id:number;customer:string;status:string;version:number;created_at:string;items:Line[]};
type Adjustment = {id:number;sku:string;name:string;delta:number;reason:string;requested_by:string;status:string};
type Event = {id:number;actor:string;action:string;detail:string;created_at:string};

export default function App() {
  const [filter,setFilter]=useState('');
  const match=(value:string)=>value.toLowerCase().includes(filter.toLowerCase().trim());
  const [session,setSession]=useState<Session|null>(null);
  const [loading,setLoading]=useState(true);
  const [products,setProducts]=useState<Product[]>([]);
  const [orders,setOrders]=useState<Order[]>([]);
  const [adjustments,setAdjustments]=useState<Adjustment[]>([]);
  const [events,setEvents]=useState<Event[]>([]);
  const [tab,setTab]=useState('Orders');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [customer,setCustomer]=useState('');
  const [sku,setSku]=useState('BX-101');
  const [quantity,setQuantity]=useState(6);
  const [cart,setCart]=useState<{sku:string;quantity:number}[]>([]);
  const [delta,setDelta]=useState(10);
  const [reason,setReason]=useState('');
  const request=useRef(0);
  const [connected,setConnected]=useState(false);
  const refresh = useCallback(async()=>{
    const ticket=++request.current;
    const [p,o,a,e]=await Promise.all([api<Product[]>('/products'),api<Order[]>('/orders'),api<Adjustment[]>('/adjustments'),api<Event[]>('/audit')]);
    if(ticket!==request.current)return;
    setProducts(p);setOrders(o);setAdjustments(a);setEvents(e);
  },[]);
  useEffect(()=>{api<Session>('/session').then(value=>{setSession(value);setCsrf(value.csrf);}).catch(e=>setError(e.message)).finally(()=>setLoading(false));},[]);
  useEffect(()=>{if(session?.user)refresh().catch(e=>setError(e.message));},[session,refresh]);
  useEffect(()=>{
    if(isDemo || !session?.user)return;
    let stopped=false, socket:WebSocket, timer=0;
    function connect(){
      socket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/api/live');
      const sync=()=>{if(!stopped)refresh().catch(()=>setError('Refresh failed. Check your connection or sign in again.'));};
      socket.onopen=()=>{if(!stopped){setConnected(true);sync()}};
      socket.onmessage=sync;
      socket.onclose=()=>{if(!stopped){setConnected(false);timer=window.setTimeout(connect,4000)}};
    }
    connect();
    return ()=>{stopped=true;setConnected(false);clearTimeout(timer);socket.close();request.current++};
  },[session?.user,refresh]);
  async function act(work:()=>Promise<unknown>,success:string) {setBusy(true);setError('');setMessage('');try{await work();await refresh();setMessage(success);}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  async function create(event:FormEvent){event.preventDefault();await act(async()=>{await api('/orders',{customer,items:cart.length?cart:[{sku,quantity}],key:crypto.randomUUID()});setCustomer('');setCart([]);},'Order created. It is ready to pick.');}
  function addLine(){setCart(old=>{const others=old.filter(line=>line.sku!==sku);return [...others,{sku,quantity}];});}
  if(loading)return <div className="empty">Opening Stockroom...</div>;
  if(!session?.user)return <SignIn onLogin={setSession}/>;
  const pending=adjustments.filter(a=>a.status==='pending');
  return <Shell user={session.user} onLogout={()=>{api('/logout',{}).then(()=>setSession(null)).catch(e=>setError(e.message));}}><div className="content">
    <div className="page-heading"><h1>Orders and stock</h1>{!isDemo&&<span role="status" className="feed">{connected?"Live updates":"Reconnecting · manual refresh available"}</span>}<div className="buttons"><button disabled={busy} onClick={()=>act(refresh,'Up to date.')}><RefreshCw size={14}/>Refresh</button><button className="primary" onClick={()=>{setTab('Orders');requestAnimationFrame(() => document.getElementById('customer')?.focus());}}><Plus size={16}/>New order</button></div></div>
    <Notice error={error} message={message}/>
    <dl className="stats"><Stat label="Orders to pick" value={orders.filter(o=>['new','shortage'].includes(o.status)).length}/><Stat label="Ready for loading" value={orders.filter(o=>o.status==='ready').length}/><Stat label="Boxes on hand" value={products.reduce((n,p)=>n+p.on_hand,0)}/><Stat label="Pending stock changes" value={pending.length}/></dl>
    <div className="tabs" role="tablist" onKeyDown={ev=>{
 const tabs=Array.from(ev.currentTarget.querySelectorAll("button")), i=tabs.indexOf(ev.target as HTMLButtonElement);
 const j=({ArrowLeft:(i+tabs.length-1)%tabs.length,ArrowRight:(i+1)%tabs.length,Home:0,End:tabs.length-1} as Record<string,number>)[ev.key];
 if(typeof j==="number"){ev.preventDefault();tabs[j].focus();tabs[j].click()}
 }} aria-label="Stockroom sections">{['Orders','Stock & approvals','Activity'].map(t=><button key={t} role="tab" tabIndex={tab===t?0:-1} aria-selected={tab===t} className={tab===t?'selected':''} onClick={()=>{setFilter("");setTab(t)}}>{t}</button>)}</div>
    {tab==='Orders'&&<div className="split"><section className="panel"><div className="panel-header"><div><h2>Orders</h2></div><span className="count">{orders.length} {orders.length === 1 ? 'order' : 'orders'}</span></div><div className="finder"><label>Find by customer, order number, status or SKU<input type="search" value={filter} onChange={e=>setFilter(e.target.value)} /></label>{filter&&<button type="button" onClick={()=>setFilter('')}>Clear</button>}</div><small role="status">{filter&&((orders.filter(o=>match([o.customer,o.status,o.id,...o.items.map(i=>i.sku)].join(" "))).length??0)+' matches')}</small>{orders.length===0?<Empty title="No orders yet">Enter a customer and choose a product. The app will check available stock when you pick it.</Empty>:orders.filter(o=>match([o.customer,o.status,o.id,...o.items.map(i=>i.sku)].join(" "))).map(order=>{const picked=order.items.reduce((n,i)=>n+i.picked,0),total=order.items.reduce((n,i)=>n+i.quantity,0);return <article key={order.id} className="order-card"><div className="order-top"><h3>Order #{String(order.id).padStart(3,'0')}</h3><Badge value={order.status}/></div><p>{order.customer} · {date(order.created_at)}</p><div className="order-lines">{order.items.map(item=><div className="order-line" key={item.sku}><span className="aisle">{item.aisle}</span><span>{item.name}</span><span className="quantity">{item.picked} / {item.quantity}</span></div>)}</div><div className="progress" role="progressbar" aria-label="Boxes picked" aria-valuemin={0} aria-valuemax={total} aria-valuenow={picked}><span style={{width:`${picked/total*100}%`}}/></div>{order.status==='shortage'&&<p className="muted" style={{marginBottom:12}}>{total-picked} boxes are missing. Request a stock change after a recount.</p>}<div className="buttons">{['new','shortage'].includes(order.status)&&<button className="primary small" disabled={busy} onClick={()=>act(()=>api(`/orders/${order.id}/pick`,{version:order.version,key:crypto.randomUUID()}),'Pick list updated.')}><PackageCheck size={14}/>Pick available stock</button>}{order.status==='ready'&&<button className="primary small" disabled={busy} onClick={()=>act(()=>api(`/orders/${order.id}/load`,{version:order.version,key:crypto.randomUUID()}),'Loading recorded.')}><ArrowRight size={14}/>Mark loaded</button>}{order.status==='loaded'&&<span className="muted">Loading complete. See Activity for the record.</span>}</div></article>})}</section>
      <aside><form className="panel" onSubmit={create}><div className="panel-header"><div><h2>Create an order</h2></div></div><label>Customer or destination<input id="customer" required maxLength={120} value={customer} onChange={e=>setCustomer(e.target.value)} placeholder="West Side Market"/></label><label>Product<select value={sku} onChange={e=>setSku(e.target.value)}>{products.map(p=><option value={p.sku} key={p.sku}>{p.name} ({p.on_hand} available)</option>)}</select></label><div className="form-row"><label>Number of boxes<input type="number" min={1} max={10000} required value={quantity} onChange={e=>setQuantity(Number(e.target.value))}/></label><button type="button" style={{alignSelf:'center'}} disabled={quantity<1||quantity>10000} onClick={addLine}>Add line</button></div>{cart.length>0&&<div style={{marginBottom:15}}>{cart.map(line=><div className="order-line" key={line.sku}><span>{line.sku} × {line.quantity}</span><button type="button" className="text-button small" onClick={()=>setCart(cart.filter(l=>l.sku!==line.sku))}>Remove</button></div>)}</div>}<button className="primary" disabled={busy} type="submit"><Plus size={15}/>Create order</button></form></aside></div>}
    {tab==='Stock & approvals'&&<div className="split"><div><section className="panel"><div className="panel-header"><div><h2>Stock on hand</h2></div></div><div className="table-wrap"><table><thead><tr><th>Product</th><th>Aisle</th><th>Boxes</th></tr></thead><tbody>{products.map(p=><tr key={p.sku}><td><strong>{p.name}</strong><small>{p.sku}</small></td><td className="mono">{p.aisle}</td><td><strong>{p.on_hand}</strong></td></tr>)}</tbody></table></div></section><section className="panel"><div className="panel-header"><div><h2>Stock change requests</h2><p>{session.manager?'Review the count and reason before approving.':(isDemo?'Switch to manager view to review a request.':'Sign in as manager to review a request.')}</p></div></div>{adjustments.length===0?<Empty title="No stock changes yet">A recount or delivery can start a request.</Empty>:adjustments.map(a=><article className="order-card" key={a.id}><div className="order-top"><h3>{a.name} · {a.delta>0?'+':''}{a.delta}</h3><Badge value={a.status}/></div><p>{a.reason}</p><p className="tiny">Requested by {a.requested_by}</p>{a.status==='pending'&&session.manager&&<div className="buttons"><button disabled={busy} className="primary small" onClick={()=>act(()=>api(`/adjustments/${a.id}/review`,{approve:true}),'Stock change approved.')}>Approve</button><button disabled={busy} className="small" onClick={()=>act(()=>api(`/adjustments/${a.id}/review`,{approve:false}),'Stock change rejected.')}>Reject</button></div>}</article>)}</section></div><form className="panel" onSubmit={e=>{e.preventDefault();act(async()=>{await api('/adjustments',{sku,delta,reason});setReason('');},'Stock change sent for review.');}}><h2>Request a stock change</h2><p className="muted">A manager checks it before the count changes.</p><label>Product<select value={sku} onChange={e=>setSku(e.target.value)}>{products.map(p=><option key={p.sku}>{p.sku}</option>)}</select></label><label>Change in boxes<input type="number" min={-10000} max={10000} value={delta} onChange={e=>setDelta(Number(e.target.value))} required/></label><label>Reason<textarea rows={3} maxLength={300} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Recount found 10 boxes in the next aisle." required/></label><button className="primary" disabled={busy||delta===0}>Send for review</button></form></div>}
    {tab==='Activity'&&<section className="panel"><div className="panel-header"><div><h2>Activity</h2></div></div>{events.length===0?<Empty title="No activity yet"/>:events.map(event=><div className="activity" key={event.id}><div><h3>{event.action}</h3><p>{event.detail}</p><small>{event.actor} · {date(event.created_at)}</small></div></div>)}</section>}
  </div></Shell>;
}
