# -*- coding: utf-8 -*-
# 종목 페이지 본문을 큐넷 공식 정보(공공데이터포털 API: InquiryInformationTradeNTQSVC)와 공식 통계(data/stats.json)로 채우고 공개(ready)로 바꿉니다.
# 시험 과목·검정방법·합격 기준·관련학과는 큐넷 "취득방법" 항목, 응시자격은 국가기술자격법 시행령 별표 4의2,
# 소방안전관리자 자격은 화재의 예방 및 안전관리에 관한 법률 시행령 별표 4에서 확인한 내용입니다 (2026년 12월 확인).
# 실행: python tools/fill-cert-pages.py   (data/certs.json 을 직접 고칩니다)
import json, sys
sys.stdout.reconfigure(encoding='utf-8')

PATH = 'data/certs.json'
cfg = json.load(open(PATH, encoding='utf-8'))
stats = json.load(open('data/stats.json', encoding='utf-8'))
ST = {c['jmCd']: c for c in stats['certs'] if c.get('hasData')}
ASOF = stats['fetchedAt'][:10]
BASE = stats['baseYY']

# 큐넷 공식 정보 (취득방법 항목)
D = {
 'industrial-safety-industrial-engineer': dict(
   w=['산업재해 예방 및 안전보건교육', '인간공학 및 위험성 평가·관리', '기계·기구 및 설비 안전 관리', '전기 및 화학설비 안전 관리', '건설공사 안전 관리'],
   p='복합형 (필답형 1시간 55점 + 작업형 1시간 정도 45점)', ps=['산업안전관리 실무'], plabel='실기 · 복합형 (필답형 + 작업형)',
   rel='대학 및 전문대학의 안전공학, 산업안전공학, 보건안전학 관련학과',
   lead='제조업 등 사업장의 안전관리 분야 산업기사 자격입니다. 필기 5과목과 실기 복합형(필답형 + 작업형)으로 치릅니다.', kind='산업기사', pair='industrial-safety-engineer', pairname='산업안전기사'),
 'construction-safety-engineer': dict(
   w=['산업재해 예방 및 안전보건교육', '인간공학 및 위험성 평가·관리', '건설재료', '건설시공', '건설공사 안전관리'],
   p='복합형 (필답형 1시간 30분 60점 + 작업형 50분 정도 40점)', ps=['건설안전 실무'], plabel='실기 · 복합형 (필답형 + 작업형)',
   rel='대학과 전문대학의 산업안전공학, 건설안전공학, 토목공학, 건축공학 관련학과',
   lead='건설 분야 안전관리 기사 자격입니다. 필기 5과목과 실기 복합형(필답형 + 작업형)으로 치릅니다.', kind='기사', pair='construction-safety-industrial-engineer', pairname='건설안전산업기사'),
 'construction-safety-industrial-engineer': dict(
   w=['산업재해 예방 및 안전보건교육', '인간공학 및 위험성 평가·관리', '건설재료 및 시공', '건설공사 안전관리'],
   p='복합형 (필답형 1시간 60점 + 작업형 50분 정도 40점)', ps=['건설안전 실무'], plabel='실기 · 복합형 (필답형 + 작업형)',
   rel='대학과 전문대학의 산업안전공학, 건설안전공학, 토목공학, 건축공학 관련학과',
   lead='건설 분야 안전관리 산업기사 자격입니다. 필기 4과목과 실기 복합형(필답형 + 작업형)으로 치릅니다.', kind='산업기사', pair='construction-safety-engineer', pairname='건설안전기사'),
 'electrical-engineer': dict(
   w=['전기자기학', '전력공학', '전기기기', '회로이론 및 제어공학', '전기설비기술기준'],
   p='필답형 (2시간 30분)', ps=['전기설비 설계 및 관리'], plabel='실기 · 필답형 (2시간 30분)',
   rel='대학의 전기공학, 전기제어공학, 전기전자공학 등 관련학과',
   lead='전기 분야의 대표 기사 자격입니다. 필기 5과목과 실기 필답형으로 치릅니다.', kind='기사', pair='electrical-industrial-engineer', pairname='전기산업기사'),
 'electrical-industrial-engineer': dict(
   w=['전기자기학', '전력공학', '전기기기', '회로이론', '전기설비기술기준'],
   p='필답형 (2시간)', ps=['전기설비 설계 및 관리'], plabel='실기 · 필답형 (2시간)',
   rel='대학의 전기공학, 전기제어공학, 전기전자공학 등 관련학과',
   lead='전기 분야 산업기사 자격입니다. 필기 5과목과 실기 필답형으로 치릅니다.', kind='산업기사', pair='electrical-engineer', pairname='전기기사'),
 'electrical-construction-engineer': dict(
   w=['전기응용 및 공사재료', '전력공학', '전기기기', '회로이론 및 제어공학', '전기설비기술기준'],
   p='필답형 (2시간 30분)', ps=['전기설비 견적 및 시공'], plabel='실기 · 필답형 (2시간 30분)',
   rel='대학의 전기공학, 전기시스템공학, 전기제어공학 등 전기 관련학과',
   lead='전기공사 분야 기사 자격입니다. 필기 5과목과 실기 필답형으로 치릅니다.', kind='기사', pair='electrical-construction-industrial-engineer', pairname='전기공사산업기사'),
 'electrical-construction-industrial-engineer': dict(
   w=['전기응용', '전력공학', '전기기기', '회로이론', '전기설비기술기준'],
   p='필답형 (2시간)', ps=['전기설비 견적 및 시공'], plabel='실기 · 필답형 (2시간)',
   rel='전문대학 및 대학의 전기공학, 전기제어공학, 전기전자과, 전기설비과, 전기통신과 등 관련학과',
   lead='전기공사 분야 산업기사 자격입니다. 필기 5과목과 실기 필답형으로 치릅니다.', kind='산업기사', pair='electrical-construction-engineer', pairname='전기공사기사'),
 'fire-protection-engineer-electrical': dict(
   w=['소방원론', '소방전기일반', '소방관계법규', '소방전기시설의 구조 및 원리'],
   p='필답형 (3시간)', ps=['소방전기시설 설계 및 시공 실무'], plabel='실기 · 필답형 (3시간)',
   rel='대학 및 전문대학의 소방학, 건축설비공학, 기계설비학, 가스냉동학, 공조냉동학 관련학과',
   lead='전기 분야 소방시설 기사 자격입니다. 필기 4과목과 실기 필답형으로 치릅니다.', kind='기사', pair='fire-protection-industrial-engineer-electrical', pairname='소방설비산업기사(전기)', fire=True),
 'fire-protection-engineer-mechanical': dict(
   w=['소방원론', '소방유체역학', '소방관계법규', '소방기계시설의 구조 및 원리'],
   p='필답형 (3시간)', ps=['소방기계시설 설계 및 시공 실무'], plabel='실기 · 필답형 (3시간)',
   rel='대학 및 전문대학의 소방학, 건축설비공학, 기계설비학, 가스냉동학, 공조냉동학 관련학과',
   lead='기계 분야 소방시설 기사 자격입니다. 필기 4과목과 실기 필답형으로 치릅니다.', kind='기사', pair='fire-protection-industrial-engineer-mechanical', pairname='소방설비산업기사(기계)', fire=True),
 'fire-protection-industrial-engineer-electrical': dict(
   w=['소방원론', '소방전기일반', '소방관계법규', '소방전기시설의 구조 및 원리'],
   p='필답형 (2시간 30분)', ps=['소방전기시설 설계 및 시공 실무'], plabel='실기 · 필답형 (2시간 30분)',
   rel='대학 및 전문대학의 소방학, 건축설비공학, 기계설비학, 가스냉동학, 공조냉동학 관련학과',
   lead='전기 분야 소방시설 산업기사 자격입니다. 필기 4과목과 실기 필답형으로 치릅니다.', kind='산업기사', pair='fire-protection-engineer-electrical', pairname='소방설비기사(전기)', fire=True),
 'fire-protection-industrial-engineer-mechanical': dict(
   w=['소방원론', '소방유체역학', '소방관계법규', '소방기계시설의 구조 및 원리'],
   p='필답형 (2시간 30분)', ps=['소방기계시설 설계 및 시공 실무'], plabel='실기 · 필답형 (2시간 30분)',
   rel='대학 및 전문대학의 소방학, 건축설비공학, 기계설비학, 가스냉동학, 공조냉동학 관련학과',
   lead='기계 분야 소방시설 산업기사 자격입니다. 필기 4과목과 실기 필답형으로 치릅니다.', kind='산업기사', pair='fire-protection-engineer-mechanical', pairname='소방설비기사(기계)', fire=True),
 'information-processing-engineer': dict(
   w=['소프트웨어 설계', '소프트웨어 개발', '데이터베이스 구축', '프로그래밍 언어 활용', '정보시스템 구축관리'],
   p='필답형 (2시간 30분)', ps=['정보처리 실무'], plabel='실기 · 필답형 (2시간 30분)',
   rel='모든 학과 응시 가능',
   lead='소프트웨어 개발과 정보시스템 운영 분야의 대표 기사 자격입니다. 필기 5과목과 실기 필답형으로 치릅니다.', kind='기사', pair=None, pairname=None, anymajor=True),
 'hazardous-materials-industrial-engineer': dict(
   w=['물질의 물리·화학적 성질', '화재예방과 소화방법', '위험물의 성질 및 취급'],
   p='필답형 (2시간)', ps=['위험물 취급 실무'], plabel='실기 · 필답형 (2시간)',
   rel='전문대학 및 대학의 화학공업, 화학공학 등 관련학과',
   lead='위험물 분야 산업기사 자격입니다. 필기 3과목과 실기 필답형으로 치릅니다.', kind='산업기사', pair=None, pairname=None, hazmat=True),
 'plant-protection-engineer': dict(
   w=['식물병리학', '농림해충학', '재배원론', '농약학', '잡초방제학'],
   p='필답형 (시간은 큐넷 출제기준 참조)', ps=['식물보호 실무'], plabel='실기 · 필답형',
   rel='대학 및 전문대학의 원예학과, 화훼원예과, 농(업)생물학과, 자원식물학과, 농화학과 등',
   lead='식물 병해충과 잡초 방제 분야 기사 자격입니다. 필기 5과목과 실기 필답형으로 치릅니다.', kind='기사', pair=None, pairname=None),
}

def stat_faq(c):
    s = ST.get(c['jmCd'])
    if not s: return None
    ys = sorted(s['years'], key=lambda y: -y['year'])
    y0 = ys[0]
    wr = [y['written']['passRate'] for y in ys if y.get('written')]
    pr = [y['practical']['passRate'] for y in ys if y.get('practical')]
    w, p = y0['written'], y0['practical']
    a = (f"{y0['year']}년 필기 합격률은 {w['passRate']}%(응시 {w['examined']:,}명 중 {w['passed']:,}명 합격), "
         f"실기 합격률은 {p['passRate']}%(응시 {p['examined']:,}명 중 {p['passed']:,}명 합격)였습니다. "
         f"최근 {len(ys)}년 필기 합격률은 {min(wr)}~{max(wr)}%, 실기 합격률은 {min(pr)}~{max(pr)}%였습니다 (한국산업인력공단 통계, {ASOF} 조회).")
    return {'q': '합격률은 어느 정도인가요?', 'a': a}

ELIG_GISA = ('{pre}{jr}4년제 대학을 졸업(예정)하면 응시할 수 있고, 그 밖에 {jr}3년제 전문대 졸업 후 같은 직무분야 실무 1년, {jr}2년제 전문대 졸업 후 실무 2년, '
             '동일·유사 직무분야 실무 4년, 산업기사 취득 후 같은 직무분야 실무 1년, 기능사 취득 후 같은 직무분야 실무 3년 등의 경로가 있습니다. '
             '학점은행제로 106학점 이상을 인정받으면(전환 학점 외 학점 18학점 이상 포함) 대학졸업예정자로 봅니다 (국가기술자격법 시행령 별표 4의2).')
ELIG_SANUP = ('{pre}{jr}2년제·3년제 전문대학 또는 대학을 졸업(예정)하면 응시할 수 있고, 그 밖에 기능사 이상 자격을 취득한 뒤 같은 직무분야 실무 1년, 동일·유사 직무분야 실무 2년 등의 경로가 있습니다. '
              '학점은행제로 41학점 이상을 인정받으면 2년제 대학졸업예정자로 봅니다 (국가기술자격법 시행령 별표 4의2).')

for c in cfg['certs']:
    d = D.get(c['slug'])
    if not d: continue
    ct = c['content']
    n = len(d['w'])
    rel = d['rel']
    anym = d.get('anymajor')
    if anym:
        pre, jr = '큐넷 종목 정보에 모든 학과 응시 가능으로 안내되어 있어 전공과 관계없이 ', ''
    else:
        pre, jr = f"큐넷 종목 정보의 관련학과는 {rel}입니다. ", '관련학과 '
    elig = (ELIG_GISA if d['kind'] == '기사' else ELIG_SANUP).format(pre=pre, jr=jr)

    ct['lead'] = d['lead']
    ct['examNote'] = '필기에 합격하면 2년 동안 필기가 면제되고 실기만 볼 수 있습니다.'
    ct['written'] = {'label': f"필기 · {n}과목 객관식 {n*20}문항", 'subjects': d['w'],
                     'pass': '과목당 40점 이상, 전 과목 평균 60점 이상', 'summary': '평균 60점', 'summarySub': '과목당 40점 이상'}
    ct['practical'] = {'label': d['plabel'], 'subjects': d['ps'], 'pass': '100점 만점에 60점 이상'}

    faq = [{'q': '응시자격은 어떻게 되나요?', 'a': elig}]
    faq.append({'q': '필기 합격 기준과 과락은 어떻게 되나요?',
                'a': f"필기는 과목당 20문항(과목당 30분)이고 100점 만점에 과목당 40점 이상, 전 과목 평균 60점 이상이어야 합니다. {n}과목 중 한 과목이라도 40점 미만이면 평균이 60점을 넘어도 불합격입니다 (한국산업인력공단 큐넷)."})
    faq.append({'q': '실기는 어떤 방식인가요?', 'a': f"실기는 {d['p']}으로 치르고 100점 만점에 60점 이상이면 합격입니다 (한국산업인력공단 큐넷)."})
    sf = stat_faq(c)
    if sf: faq.append(sf)
    if d.get('pair'):
        if d['kind'] == '산업기사':
            faq.append({'q': f"{d['pairname']}에는 어떻게 올라가나요?", 'a': '산업기사를 취득한 뒤 응시하려는 종목이 속하는 동일·유사 직무분야에서 1년 이상 실무에 종사하면 기사에 응시할 수 있습니다. 같은 직무분야인지는 큐넷에서 확인하세요 (국가기술자격법 시행령 별표 4의2).'})
        else:
            faq.append({'q': '산업기사를 먼저 따면 기사 응시자격이 생기나요?', 'a': f"산업기사({d['pairname']} 등)를 취득한 뒤 동일·유사 직무분야에서 1년 이상 실무에 종사하면 기사에 응시할 수 있습니다. 같은 직무분야인지는 큐넷에서 확인하세요 (국가기술자격법 시행령 별표 4의2)."})
    if d.get('fire'):
        faq.append({'q': '소방안전관리자 자격증을 받을 수 있나요?', 'a': '소방설비기사 또는 소방설비산업기사 자격이 있으면 1급 소방안전관리자 자격증을 발급받을 수 있고, 1급·2급·3급 소방안전관리대상물에 선임될 수 있습니다 (화재의 예방 및 안전관리에 관한 법률 시행령 별표 4).'})
    if d.get('hazmat'):
        faq.append({'q': '소방안전관리자 자격증을 받을 수 있나요?', 'a': '위험물기능장, 위험물산업기사 또는 위험물기능사 자격이 있으면 2급 소방안전관리자 자격증을 발급받을 수 있고, 2급·3급 소방안전관리대상물에 선임될 수 있습니다 (화재의 예방 및 안전관리에 관한 법률 시행령 별표 4).'})
    if anym:
        faq.append({'q': '비전공자도 응시할 수 있나요?', 'a': '네, 큐넷 종목 정보에 모든 학과 응시 가능으로 안내되어 있습니다. 4년제 졸업(예정) 학력이 있으면 전공과 관계없이 응시할 수 있고, 학위가 없다면 학점은행제로 106학점 이상을 인정받아 대학졸업예정자로 인정받을 수 있습니다.'})
    ct['faq'] = faq
    ct.pop('review', None)
    ct['ready'] = True

# 소방시설관리사: 큐넷 공식 정보(응시자격, 시험과목 및 배점)
c = next(x for x in cfg['certs'] if x['slug'] == 'fire-facility-manager')
ct = c['content']
ct['lead'] = '소방시설의 점검과 유지관리를 맡는 국가전문자격입니다. 1차 객관식과 2차 논술형으로 치릅니다.'
ct['examNote'] = '시험은 1차(객관식)와 2차(논술형)로 나뉩니다. 응시자격은 경력과 학력, 자격에 따라 정해지며 경력 산정 서류심사 기준일은 제1차 시험일입니다.'
ct['written'] = {'label': '1차 · 5과목 객관식 125문항', 'k': '1차',
                 'subjects': ['소방안전관리론 및 화재역학', '소방수리학·약제화학 및 소방전기', '소방관련법령', '위험물의 성상 및 시설기준', '소방시설의 구조원리'],
                 'pass': '큐넷·소방청 시험 공고에서 확인', 'summary': '큐넷 공고', 'summarySub': '시험 공고에서 확인'}
ct['practical'] = {'label': '2차 · 논술형', 'subjects': ['소방시설의 점검실무 행정', '소방시설의 설계 및 시공'], 'pass': '큐넷·소방청 시험 공고에서 확인'}
ct['faq'] = [
 {'q': '응시자격은 어떻게 되나요?', 'a': '소방기술사 등 기술사 자격이 있거나, 소방설비기사를 취득한 뒤 소방실무경력 2년 이상, 소방설비산업기사를 취득한 뒤 3년 이상, 이공계 학사학위를 취득한 뒤 3년 이상 등 여러 경로가 있습니다. 소방공무원 5년 이상, 소방안전관리자 실무경력 등도 인정됩니다. 경력 산정 서류심사 기준일은 제1차 시험일이며, 전체 요건은 큐넷 소방시설관리사 응시자격에서 확인하세요 (한국산업인력공단 큐넷).'},
 {'q': '시험은 어떻게 치르나요?', 'a': '1차는 5과목(과목별 25문항, 총 125문항) 객관식 4지 택일형으로 125분 동안 치릅니다. 2차는 논술형으로 소방시설의 점검실무 행정과 소방시설의 설계 및 시공 두 교시(각 90분)로 치릅니다 (한국산업인력공단 큐넷).'},
 {'q': '소방안전관리자 선임 자격은 어떻게 되나요?', 'a': '소방시설관리사 자격이 있으면 특급 소방안전관리자 자격증을 발급받을 수 있고, 특급 소방안전관리대상물을 포함한 모든 급의 대상물에 선임될 수 있습니다 (화재의 예방 및 안전관리에 관한 법률 시행령 별표 4).'},
]
ct['related'] = [
 {'slug': 'fire-protection-engineer-mechanical', 'why': '응시 경로', 'text': '소방설비기사 취득 후 소방실무경력 2년 이상'},
 {'slug': 'fire-protection-engineer-electrical', 'why': '응시 경로', 'text': '전기 분야 소방설비기사도 같은 요건'},
]
ct.pop('review', None)
ct['ready'] = True

json.dump(cfg, open(PATH, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
open(PATH, 'a', encoding='utf-8').write('\n')
print('updated:', sum(1 for x in cfg['certs'] if x['content'].get('ready')), 'ready /', len(cfg['certs']))
