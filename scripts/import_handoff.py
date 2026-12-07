# -*- coding: utf-8 -*-
import json,re,pathlib,sys
source=pathlib.Path(sys.argv[1]).read_text()
root=pathlib.Path(__file__).resolve().parents[1]
dirs=[];tags={}
for line in source.splitlines():
 p=[x.strip() for x in line.split('|')[1:-1]]
 if len(p)==4 and re.fullmatch(r'\d{2}',p[0]): dirs.append(dict(id=p[0],name=p[1],examples=p[2],requirements=p[3]))
 if len(p)==3 and re.fullmatch(r'\d{2}',p[0]):tags[p[0]]=p[2].split('/')
activities=['阅读与文本分析，尝试写作和语言研究',
'练习语言表达、翻译并比较文化语境',
'阅读史料或哲学论证，核对证据与观点',
'采访、写作、策划与分析媒介内容',
'阅读法律条文，分析案例和论证',
'用文献、访谈或调查分析社会议题',
'设计教学活动，观察学习与儿童发展',
'阅读心理研究，学习统计与研究方法',
'分析经济现象、数据和贸易案例',
'学习金融模型、风险与数据分析',
'核对账目，阅读报表和分析财务信息',
'研究组织、市场需求与经营案例',
'分析公共政策、组织与社会服务',
'推导数学关系，建立模型并分析数据',
'用数学模型和实验解释物理现象',
'学习物质结构、实验与化学反应',
'观察生物与生态现象，开展实验',
'阅读地图、分析空间与地球系统数据',
'编程、调试、设计软件与计算系统',
'学习数学统计、编程与数据模型',
'学习电路、信号与通信系统',
'研究电路、控制系统与自动化实验',
'学习力学、设计制造与机器人系统',
'分析能量转换、动力系统与工程问题',
'学习结构与空间设计，分析工程方案',
'研究材料结构、性能和实验结果',
'分析工艺流程、化学反应与工程过程',
'分析环境、安全风险与工程治理方案',
'学习运输系统、力学与工程设计',
'观察生长过程，学习生产与生态管理',
'学习动物生理、疾病与诊疗基础',
'研究食品成分、加工与质量安全',
'长期学习医学基础、临床技能与实践',
'学习人体基础、疾病与公共卫生研究',
'学习相关理论、药物与临床基础',
'学习药物化学、作用机制和实验',
'学习照护、检测或康复知识与实践',
'观察、创作、设计并反复修改作品',
'训练音乐、表演或影视创作与分析',
'运动训练、人体科学与体育教学']
for i,d in enumerate(dirs):
 d.update(tags=tags[d['id']],activity=activities[i],group=('人文与社会' if i<13 else '理学与工学' if i<29 else '生命与健康' if i<37 else '艺术与体育'),source='福建省教育厅2027参考表；方向统计转录自交接文档',checked_on='2026-12-05')
questions=[]
for line in source.splitlines():
 p=[x.strip() for x in line.split('|')[1:-1]]
 if len(p)>=3 and re.fullmatch(r'Q\d+',p[0]): questions.append(dict(id=p[0],text=p[1]))
assert len(dirs)==40 and len(questions)==18
urls=[]
for line in source.split('## 10. 来源与复核入口')[1].split('## 11.')[0].splitlines():
 if line.startswith('- ') and 'https://' in line:
  name,url=line[2:].split('https://',1);urls.append({'title':name.rstrip('： '),'url':'https://'+url.strip()})
provinces='北京 天津 上海 山东 海南 浙江 河北 辽宁 江苏 福建 湖北 湖南 广东 重庆 黑龙江 吉林 安徽 江西 广西 贵州 甘肃 山西 内蒙古 河南 四川 云南 陕西 青海 宁夏 新疆 西藏'.split()
policies=[]
for p in provinces:
 url=next((x['url'] for x in urls if x['title'].startswith(p)),urls[0]['url'])
 policies.append(dict(province=p,mode='3+3（7选3）' if p=='浙江' else '3+3（6选3）' if p in ['北京',
'天津',
'上海',
'山东',
'海南'] else '3+1+2',valid_from=2027,valid_to=None,source_url=url,checked_on='2026-12-05' if p in ['福建',
'新疆',
'西藏'] else None,review_status='本次核对结构公告' if p in ['福建',
'新疆',
'西藏'] else '交接配置，待逐省复核'))
config=dict(version={'questionnaire':'1.0.0',
'rules':'1.0.0',
'weights':'1.0.0',
'directions':'1.0.0',
'data':'fj2027-20261205'},directions=dirs,questions=questions,sources=urls,policies=policies,subjects=['物理',
'化学',
'生物',
'思想政治',
'历史',
'地理',
'技术'])
(root/'data/config.json').write_text(json.dumps(config,ensure_ascii=False,indent=2)+'\n')
