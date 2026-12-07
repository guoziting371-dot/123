import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {createInterface} from 'node:readline/promises';
const reset=process.argv.includes('--reset-admin');
if(existsSync('.dev.vars')&&!reset){console.log('Local secrets already configured.');process.exit(0);}
let old=existsSync('.dev.vars')?readFileSync('.dev.vars','utf8'):'';
const rl=createInterface({input:process.stdin,output:process.stdout});
console.log('设置本地管理员密码（至少16字符）。请勿使用其他服务的密码。输入会在本机终端显示。');
const password=await rl.question('新密码：');rl.close();
if(password.length<16||password.includes('\n')||password.includes('"'))throw new Error('至少16字符，不能包含双引号或换行');
const secret=old.match(/^SESSION_SECRET="([^"]+)"/m)?.[1]??randomBytes(32).toString('hex');
const access=old.match(/^ACCESS_PASSWORD="([^"]+)"/m)?.[1]??('XK-'+randomBytes(6).toString('hex'));
writeFileSync('.dev.vars',`SESSION_SECRET="${secret}"\nADMIN_PASSWORD="${password}"\nACCESS_PASSWORD="${access}"\n`,{mode:0o600});console.log('已保存到本机忽略文件 .dev.vars；重启预览生效。');
