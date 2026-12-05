import{c,r as s,j as e,g as p,R as m,d as j,h as C}from"./index-CNeMa8UR.js";/**
 * @license lucide-react v0.460.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const k=c("CircleCheck",[["circle",{cx:"12",cy:"12",r:"10",key:"1mglay"}],["path",{d:"m9 12 2 2 4-4",key:"dzmm74"}]]);/**
 * @license lucide-react v0.460.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const R=c("Flag",[["path",{d:"M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z",key:"i9b6wo"}],["line",{x1:"4",x2:"4",y1:"22",y2:"15",key:"1cm3nv"}]]);/**
 * @license lucide-react v0.460.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const f=c("MapPin",[["path",{d:"M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0",key:"1r0f0z"}],["circle",{cx:"12",cy:"10",r:"3",key:"ilqhr7"}]]);function S({target:b,onClose:a,onBlock:d}){const[r,u]=s.useState(0),[o,y]=s.useState(""),[n,i]=s.useState("edit"),[h,x]=s.useState(""),g=async()=>{i("sending"),x("");try{await j.report(b,m[r],o.trim()),i("done")}catch(t){x(C(t)),i("edit")}};return n==="done"?e.jsxs(p,{title:"وصل بلاغك",onClose:a,children:[e.jsxs("div",{className:"empty",style:{padding:8},children:[e.jsx(k,{size:44,color:"#245C49","aria-hidden":"true"}),e.jsx("p",{className:"muted",style:{margin:0},children:"فريق سحّارة بيراجعه خلال 24 ساعة. الطرف الثاني ما يدري إنك بلّغت."})]}),d&&e.jsx("button",{className:"btn btn-outline btn-block",style:{borderColor:"#C2410C",color:"#C2410C"},onClick:d,children:"احظره بعد"}),e.jsx("button",{className:"btn btn-ghost btn-block",onClick:a,children:"تمام"})]}):e.jsxs(p,{title:"بلّغ",onClose:a,children:[e.jsx("div",{role:"radiogroup","aria-label":"سبب البلاغ",style:{display:"flex",flexDirection:"column",gap:8},children:m.map((t,l)=>e.jsxs("button",{role:"radio","aria-checked":l===r,className:"option",onClick:()=>u(l),children:[e.jsx("span",{children:t}),e.jsx("span",{style:{width:20,height:20,borderRadius:"50%",border:"2px solid #8C2F22",display:"flex",alignItems:"center",justifyContent:"center"},children:l===r&&e.jsx("span",{style:{width:10,height:10,borderRadius:"50%",background:"#8C2F22"}})})]},t))}),e.jsxs("div",{className:"field",children:[e.jsx("label",{htmlFor:"rdet",children:"تفاصيل (اختياري)"}),e.jsx("textarea",{id:"rdet",className:"input",maxLength:1e3,value:o,onChange:t=>y(t.target.value),placeholder:"وش صار؟"})]}),h&&e.jsx("div",{className:"error",role:"alert",children:h}),e.jsx("button",{className:"btn btn-danger btn-block",disabled:n==="sending",onClick:g,children:n==="sending"?"جاري الإرسال...":"أرسل البلاغ"})]})}export{k as C,R as F,f as M,S as R};
