"""Strict XLSX import, no third-party dependency. Stop before military section."""
import zipfile,xml.etree.ElementTree as E,json,pathlib,sys,hashlib,collections,re
root=pathlib.Path(__file__).resolve().parents[1]; path=pathlib.Path(sys.argv[1]);z=zipfile.ZipFile(path);ns={'m':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
ss=[''.join(x.itertext()) for x in E.fromstring(z.read('xl/sharedStrings.xml')).findall('m:si',ns)]
rows=E.fromstring(z.read('xl/worksheets/sheet1.xml')).findall('m:sheetData/m:row',ns)
# Product taxonomy, longest code prefix first. Uncovered codes remain unclassified.
mapping={'0501':'01','0502':'02','0101':'03','0601':'03','0503':'04','0301':'05','0302':'06','0303':'06','0305':'06','0401':'07','0711':'08','0201':'09','0204':'09','0203':'10','120203':'11','120204':'11','120207':'11','1202':'12','1204':'13','0701':'14','0712':'14','0702':'15','0703':'16','0710':'17','0705':'18','0706':'18','0707':'18','0708':'18','0809':'19','080717':'20','080910':'20','0807':'21','0806':'22','0808':'22','080803':'23','0802':'23','0805':'24','0810':'25','0828':'25','0804':'26','0813':'27','0817':'27','0825':'28','0829':'28','0818':'29','0819':'29','0820':'29','0901':'30','0902':'30','0905':'30','0906':'30','0907':'30','0903':'31','0904':'31','0827':'32','1002':'33','1003':'33','1001':'34','1004':'34','1005':'35','1006':'35','1008':'35','1007':'36','1010':'37','1011':'37','1304':'38','1305':'38','1301':'39','1302':'39','1303':'39','0402':'40'}
records=[]; stop=None;unknown=0
for row in rows[3:]:
 vals=[]
 for c in row:
  v=c.findtext('m:v','',ns);v=ss[int(v)] if c.attrib.get('t')=='s' and v else v
  vals.append(v.strip())
 if any(('军队' in v and ('院校' in v or '专业' in v)) or '首选科目' in v or v=='院校代码' for v in vals):stop=int(row.attrib['r']);break
 if len(vals)<5 or not vals[0].isdigit():continue
 school_code,school_name,major_code,major_name,raw=vals[:5]
 if not all([school_name,major_code,major_name,raw]):raise ValueError('Incomplete row '+row.attrib['r'])
 rule=None
 if raw=='不提科目要求':rule={'required_all':[]}
 elif re.fullmatch(r'[\u4e00-\u9fff,]+\([123]门科目考生(?:均须|必须)选考方可报考\)',raw):
  subjects=raw.split('(')[0].split(',')
  if all(s in ['物理','化学','生物','思想政治','历史','地理','技术'] for s in subjects):rule={'required_all':subjects}
 if rule is None:unknown+=1
 level='职业本科' if major_code.startswith('3') else '大类/试验班' if len(major_code)<6 or '试验班' in major_name or major_name.endswith('类') else '普通本科专业'
 direction=next((mapping[p] for p in sorted(mapping,key=len,reverse=True) if major_code.startswith(p)),None) if level!='职业本科' and '试验班' not in major_name else None
 record=dict(id=int(row.attrib['r']),school_code=school_code,school_name=school_name,major_code=major_code,major_name=major_name,direction_id=direction,level=level,province='福建',valid_from=2027,valid_to=None,raw_requirement=raw,rule=rule,requirement_status='verified_reference' if rule else 'unknown',plan_status='unknown',source_url='https://jyt.fujian.gov.cn/ztzl/fjsgkzhgg/zctz/202502/t20250214_6715078.htm',source_row=int(row.attrib['r']),updated_on='2026-12-05',tags=['师范'] if '师范' in major_name else [])
 records.append(record)
(root/'data/official.jsonl').write_text('\n'.join(json.dumps(x,ensure_ascii=False,separators=(',',':')) for x in records)+'\n')
metadata=dict(records=len(records),schools=len(set(x['school_code'] for x in records)),unclassified=sum(x['direction_id'] is None for x in records),unknown_rules=unknown,empty_required_fields=0,military_start_row=stop,sha256=hashlib.sha256(path.read_bytes()).hexdigest(),checked_on='2026-12-05',source='福建省教育厅2027参考表',scope='选科要求参考，非实际招生计划；跨省只作参考',classification='产品代码前缀映射v1；与交接旧版分类计数可能不同，不据此改写原始记录')
(root/'data/import-audit.json').write_text(json.dumps(metadata,ensure_ascii=False,indent=2)+'\n')
def q(s):return "'"+str(s).replace("'","''")+"'"
with (root/'data/official.sql').open('w') as out:
 out.write('CREATE TABLE IF NOT EXISTS majors (id INTEGER PRIMARY KEY, school TEXT NOT NULL, major TEXT NOT NULL, direction TEXT, body TEXT NOT NULL);\nDELETE FROM majors;\n')
 for x in records:out.write('INSERT INTO majors VALUES (%d,%s,%s,%s,%s);\n'%(x['id'],q(x['school_name']),q(x['major_name']),q(x['direction_id']) if x['direction_id'] else 'NULL',q(json.dumps(x,ensure_ascii=False,separators=(',',':')))))
 out.write('CREATE INDEX IF NOT EXISTS majors_direction ON majors(direction);\n')
print(json.dumps(metadata,ensure_ascii=False))
