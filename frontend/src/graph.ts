export type Kind = 'app'|'layer'|'feature'|'external'
export type Item = {
  id: string; label: string; kind: Kind; parentId?: string|null;
  description?: string; paths?: string[]; layerType?: string
}
export type Link = { source: string; target: string; label?: string }
export type Graph = {
  nodes: Item[]; edges: Link[]; orca: { configured: boolean };
  demo?: boolean; warnings?: string[]
}
export type Entry = { parent: string|null; selected: string }
export function indexGraph(graph: Graph) {
  const items = new Map(graph.nodes.map(n=>[n.id,n]))
  const children = new Map<string|null, Item[]>()
  for(const n of graph.nodes) {
    const id = n.parentId || null
    if(!children.has(id)) children.set(id, [])
    children.get(id)!.push(n)
  }
  const path = (id?: string|null) => {
    const list: Item[] = [], seen = new Set<string>()
    let n = id ? items.get(id) : undefined
    while(n && !seen.has(n.id)) {
      list.unshift(n); seen.add(n.id)
      n = n.parentId ? items.get(n.parentId) : undefined
    }
    return list
  }
  function visible(parent:string|null) {
    const nodes = children.get(parent) ?? []
    const project = (id:string) => path(id).find(n=>(n.parentId||null)===parent)
    const pairs = new Map<string,Link>()
    for(const e of graph.edges) {
      const source = project(e.source)?.id, target = project(e.target)?.id
      if(!source || !target || source===target) continue
      const key = JSON.stringify([source,target])
      if(!pairs.has(key)) pairs.set(key,{source,target,label:e.label})
    }
    return { nodes, edges: [...pairs.values()] }
  }
  function neighbors(id:string) {
    const incoming = new Set<string>(), outgoing = new Set<string>()
    const belongs = (x:string) => path(x).some(n=>n.id===id)
    for (const e of graph.edges) {
      if(belongs(e.source) && !belongs(e.target)) outgoing.add(e.target)
      if(belongs(e.target) && !belongs(e.source)) incoming.add(e.source)
    }
    return { incoming:[...incoming], outgoing:[...outgoing] }
  }
  return { items, children, path, visible, neighbors }
}
export type Index = ReturnType<typeof indexGraph>
export function initial(ix: Index): Entry {
  const roots = ix.children.get(null) ?? []
  return {parent:null,selected:(roots.find(n=>n.kind==='app')??roots[0])?.id??''}
}
export function focus(ix: Index, id: string): Entry {
  const n=ix.items.get(id)
  return n ? {parent:n.parentId||null,selected:n.id} : initial(ix)
}
export function descend(ix:Index, id:string): Entry | null {
  const child=ix.children.get(id)?.[0]
  return child ? focus(ix,child.id) : null
}
export function ascend(ix:Index, entry:Entry):Entry {
  return entry.parent ? focus(ix, entry.parent) : entry
}
export function layout(nodes: Item[], links: Link[]) {
  const points = new Map<string,{x:number,y:number}>()
  const count = nodes.length
  if(!count) return points
  // Prioritize a single dependency hub; distribute other nodes in two balanced lanes.
  const degree=(id:string)=>links.filter(e=>e.source===id || e.target===id).length
  const hub=[...nodes].sort((a,b)=>degree(b.id)-degree(a.id))[0]
  if(count>=3 && count<=9 && degree(hub.id)>=2) {
    const others=nodes.filter(n=>n!==hub)
    const inputs=others.filter(n=>links.some(e=>e.source===n.id && e.target===hub.id))
    const rest=others.filter(n=>!inputs.includes(n))
    const order=inputs.concat(rest)
    const split=Math.ceil(order.length/2)
    points.set(hub.id, {x:308,y:0})
    ;[order.slice(0,split),order.slice(split)].forEach((lane,col)=>{
      lane.forEach((n,i)=>points.set(n.id,{x:col*616,y:(i-(lane.length-1)/2)*190}))
    })
    return points
  }
  const cols=count===1?1:count<=4?2:Math.ceil(Math.sqrt(count*0.95))
  const rows=Math.ceil(count/cols)
  nodes.forEach((n,i)=>{
    const row=Math.floor(i/cols),len=row===rows-1?count-row*cols:cols
    points.set(n.id,{x:((i%cols)+(cols-len)/2)*310,y:row*193})
  })
  return points
}
export function endpoints(a:{x:number,y:number},b:{x:number,y:number}) {
  if(Math.abs(a.x-b.x)*.78>=Math.abs(a.y-b.y)) {
    return a.x<b.x?['right','left']:['left','right']
  }
  return a.y<b.y?['bottom','top']:['top','bottom']
}
