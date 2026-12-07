import handler from 'vinext/server/fetch-handler';
import {handleApi,authorizePage,cleanup} from '../server/api.mjs';
export default {
 async fetch(request: Request, env: any, ctx: any) {
  const path=new URL(request.url).pathname;
  if(path.startsWith('/api/')) return handleApi(request,env);
  if(['/profile','/assessment','/review','/report'].includes(path)&&!await authorizePage(request,env))return Response.redirect(new URL('/redeem',request.url),302);
  const response=await handler.fetch(request,env,ctx);
  const headers=new Headers(response.headers);headers.set('X-Content-Type-Options','nosniff');headers.set('Referrer-Policy','same-origin');headers.set('X-Frame-Options','DENY');
  if(['/profile','/assessment','/review','/report','/admin'].includes(path))headers.set('Cache-Control','no-store');
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
 },
 async scheduled(_event: any,env: any,ctx: any){ctx.waitUntil(cleanup(env));}
};
