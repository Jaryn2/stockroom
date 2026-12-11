import { demoStore, now, integer, shortText } from './demo-store';

type Product = {sku:string;name:string;aisle:string;on_hand:number;version:number};
type Order = {id:number;customer:string;status:string;version:number;created_at:string;items:(Product & {quantity:number;picked:number})[]};
type Adjustment = {id:number;sku:string;name:string;delta:number;reason:string;requested_by:string;status:string;base_version:number};
type Event = {id:number;actor:string;action:string;detail:string;created_at:string};
type State = {role:string;products:Product[];orders:Order[];adjustments:Adjustment[];events:Event[];keys:Record<string,{fingerprint:string;order_id:number}>};

const store = demoStore<State>('jaryn-stockroom-demo-v1', () => {
  const products = [
    {sku:'BX-101',name:'Original potato chips',aisle:'A-01',on_hand:84,version:0},
    {sku:'BX-204',name:'Pretzel snack packs',aisle:'A-04',on_hand:36,version:0},
    {sku:'BX-305',name:'Trail mix cartons',aisle:'B-02',on_hand:8,version:0},
    {sku:'BX-408',name:'Sparkling water cases',aisle:'C-03',on_hand:52,version:0},
  ];
  return {role:'worker',products,orders:[{id:1,customer:'West Side Market',status:'new',version:0,created_at:now(),items:[{...products[2],quantity:12,picked:0}]}],adjustments:[],events:[],keys:{}};
});

export const resetDemo = () => store.reset();
export async function demoRequest(path: string, body?: unknown): Promise<unknown> {
  const state = store.read();
  const input = (body ?? {}) as Record<string, unknown>;
  const record = (action:string,detail:string) => state.events.unshift({id:state.events.length+1,actor:state.role,action,detail,created_at:now()});
  const save = (value:unknown) => {store.write(state);return structuredClone(value);};
  if (path === '/session') return {user:state.role,csrf:'browser-demo',manager:state.role === 'manager'};
  if (path === '/demo/role') {
    if (!['worker','manager'].includes(String(input.role))) throw new Error('Choose worker or manager.');
    state.role = String(input.role);return save({});
  }
  if (path === '/products') return state.products;
  if (path === '/orders' && body === undefined) return state.orders;
  if (path === '/adjustments' && body === undefined) return state.adjustments;
  if (path === '/audit') return state.events;

  const orderAction = path.match(/^\/orders\/(\d+)\/(pick|load)$/);
  const requestKey = typeof input.key === 'string' ? input.key : '';
  const fingerprint = JSON.stringify({path,...input,key:undefined});
  if ((path === '/orders' || orderAction) && body !== undefined) {
    if (!requestKey) throw new Error('This action needs a request key.');
    const previous = state.keys[requestKey];
    if (previous) {
      if (previous.fingerprint !== fingerprint) throw new Error('This request key belongs to another action.');
      return state.orders.find(order => order.id === previous.order_id);
    }
  }
  if (path === '/orders') {
    const customer = shortText(input.customer,120);
    const items = input.items as {sku:string;quantity:number}[];
    if (!Array.isArray(items) || !items.length || items.length > 20 || new Set(items.map(item=>item.sku)).size !== items.length) throw new Error('Choose between 1 and 20 different products.');
    const lines = items.map(item => {
      const product = state.products.find(product => product.sku === item.sku);
      if (!product) throw new Error('Product not found.');
      return {...product,quantity:integer(item.quantity,1,10000),picked:0};
    });
    const order:Order = {id:Math.max(0,...state.orders.map(order=>order.id))+1,customer,status:'new',version:0,created_at:now(),items:lines};
    state.orders.unshift(order);state.keys[requestKey] = {fingerprint,order_id:order.id};
    record('Order created',`Order #${order.id} for ${customer}`);return save(order);
  }
  if (orderAction) {
    const order = state.orders.find(order => order.id === Number(orderAction[1]));
    if (!order) throw new Error('Order not found.');
    if (order.version !== input.version) throw new Error('This order changed. Refresh before trying again.');
    if (orderAction[2] === 'pick') {
      if (!['new','shortage'].includes(order.status)) throw new Error('This order cannot be picked.');
      for (const line of order.items) {
        const product = state.products.find(product=>product.sku === line.sku)!;
        const picked = Math.min(line.quantity-line.picked,product.on_hand);
        if (picked) {product.on_hand -= picked;product.version += 1;line.picked += picked;}
      }
      order.status = order.items.every(line=>line.picked === line.quantity) ? 'ready' : 'shortage';
      record('Stock picked',`Order #${order.id}: ${order.status}`);
    } else {
      if (order.status !== 'ready') throw new Error('Pick every box before loading.');
      order.status = 'loaded';record('Order loaded',`Order #${order.id}`);
    }
    order.version += 1;state.keys[requestKey] = {fingerprint,order_id:order.id};return save(order);
  }
  if (path === '/adjustments') {
    const product = state.products.find(product=>product.sku === input.sku);
    if (!product) throw new Error('Product not found.');
    const delta = integer(input.delta,-10000,10000);
    if (!delta) throw new Error('The stock change cannot be zero.');
    const adjustment:Adjustment = {id:state.adjustments.length+1,sku:product.sku,name:product.name,delta,reason:shortText(input.reason,300),requested_by:state.role,status:'pending',base_version:product.version};
    state.adjustments.unshift(adjustment);record('Stock change requested',`${product.sku}: ${delta}`);return save(adjustment);
  }
  const review = path.match(/^\/adjustments\/(\d+)\/review$/);
  if (review) {
    if (state.role !== 'manager') throw new Error('Switch to manager view to review this request.');
    const adjustment = state.adjustments.find(adjustment=>adjustment.id === Number(review[1]));
    if (!adjustment || adjustment.status !== 'pending') throw new Error('This request is missing or already reviewed.');
    if (typeof input.approve !== 'boolean') throw new Error('Choose approve or reject.');
    const product = state.products.find(product=>product.sku === adjustment.sku)!;
    if (input.approve) {
      if (product.version !== adjustment.base_version) throw new Error('Stock changed after this request. Reject it and request a fresh count.');
      if (product.on_hand+adjustment.delta < 0) throw new Error('Stock cannot fall below zero.');
      product.on_hand += adjustment.delta;product.version += 1;
    }
    adjustment.status = input.approve ? 'approved' : 'rejected';record('Stock change reviewed',`${product.sku}: ${adjustment.status}`);return save(adjustment);
  }
  throw new Error('This action is not available in the sample demo.');
}
