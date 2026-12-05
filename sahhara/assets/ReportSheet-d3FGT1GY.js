import{c,r as s,j as e,e as m,R as p,d as g,g as C}from"./index-JniAcMqV.js";/**
 * @license lucide-react v0.460.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const k=c("CircleCheck",[["circle",{cx:"12",cy:"12",r:"10",key:"1mglay"}],["path",{d:"m9 12 2 2 4-4",key:"dzmm74"}]]);/**
 * @license lucide-react v0.460.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const f=c("Flag",[["path",{d:"M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z",key:"i9b6wo"}],["line",{x1:"4",x2:"4",y1:"22",y2:"15",key:"1cm3nv"}]]);/**
 * @license lucide-react v0.460.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const N=c("Send",[["path",{d:"M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z",key:"1ffxy3"}],["path",{d:"m21.854 2.147-10.94 10.939",key:"12cjpa"}]]);function R({target:b,onClose:a,onBlock:d}){const[r,u]=s.useState(0),[o,y]=s.useState(""),[n,l]=s.useState("edit"),[h,x]=s.useState(""),j=async()=>{l("sending"),x("");try{await g.report(b,p[r],o.trim()),l("done")}catch(t){x(C(t)),l("edit")}};return n==="done"?e.jsxs(m,{title:"وصل بلاغك",onClose:a,children:[e.jsxs("div",{className:"empty",style:{padding:8},children:[e.jsx(k,{size:44,color:"#245C49","aria-hidden":"true"}),e.jsx("p",{className:"muted",style:{margin:0},children:"فريق سحّارة بيراجعه خلال 24 ساعة. الطرف الثاني ما يدري إنك بلّغت."})]}),d&&e.jsx("button",{className:"btn btn-outline btn-block",style:{borderColor:"#C2410C",color:"#C2410C"},onClick:d,children:"احظره بعد"}),e.jsx("button",{className:"btn btn-ghost btn-block",onClick:a,children:"تمام"})]}):e.jsxs(m,{title:"بلّغ",onClose:a,children:[e.jsx("div",{role:"radiogroup","aria-label":"سبب البلاغ",style:{display:"flex",flexDirection:"column",gap:8},children:p.map((t,i)=>e.jsxs("button",{role:"radio","aria-checked":i===r,className:"option",onClick:()=>u(i),children:[e.jsx("span",{children:t}),e.jsx("span",{style:{width:20,height:20,borderRadius:"50%",border:"2px solid #8C2F22",display:"flex",alignItems:"center",justifyContent:"center"},children:i===r&&e.jsx("span",{style:{width:10,height:10,borderRadius:"50%",background:"#8C2F22"}})})]},t))}),e.jsxs("div",{className:"field",children:[e.jsx("label",{htmlFor:"rdet",children:"تفاصيل (اختياري)"}),e.jsx("textarea",{id:"rdet",className:"input",maxLength:1e3,value:o,onChange:t=>y(t.target.value),placeholder:"وش صار؟"})]}),h&&e.jsx("div",{className:"error",role:"alert",children:h}),e.jsx("button",{className:"btn btn-danger btn-block",disabled:n==="sending",onClick:j,children:n==="sending"?"جاري الإرسال...":"أرسل البلاغ"})]})}export{k as C,f as F,R,N as S};
