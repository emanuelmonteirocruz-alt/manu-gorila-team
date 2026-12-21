"""Monta a entrada do scripts/prime-import.ts a partir da conversa do Claude Code.

Uso: python3 -I scripts/prime-extract.py conversa.jsonl alunos.json entrada.json [desde AAAA-MM-DD]

- conversa.jsonl: transcrição da sessão (onde estão os resultados das ferramentas
  get_customer_workout_log do Prime e execute_sql do Supabase).
- alunos.json: [{"consultancy": 123, "id": "<uuid do aluno no Manu>", "dow": 1, "name": "..."}]
  (fica fora do repositório: tem dados de alunos).
- Pega o último resultado de cada registro do Prime, a última consulta das sessões do
  Manu (linhas com "full_name" e "ss") e o último cache de exercícios (coluna string_agg).
"""
import json, re, sys

conv, alunos_path, out = sys.argv[1], sys.argv[2], sys.argv[3]
desde = sys.argv[4] if len(sys.argv) > 4 else ''
alunos = json.load(open(alunos_path))
quero = {str(a['consultancy']) for a in alunos}

def text_of(c):
    if isinstance(c, str): return c
    if isinstance(c, list): return ''.join(x.get('text', '') for x in c if isinstance(x, dict))
    return ''

def sql_rows(t):
    try: r = json.loads(t).get('result', '')
    except Exception: return None
    m = re.search(r'(\[\{.*\}\])\s*</untrusted', r, re.S)
    if not m: return None
    try: return json.loads(m.group(1))
    except Exception: return None

uses, logs, sessions, cache = {}, {}, None, ''
for line in open(conv):
    try: o = json.loads(line)
    except Exception: continue
    cont = (o.get('message') or {}).get('content')
    if not isinstance(cont, list): continue
    for c in cont:
        if not isinstance(c, dict): continue
        if c.get('type') == 'tool_use': uses[c['id']] = (c['name'], c.get('input', {}))
        if c.get('type') != 'tool_result': continue
        name, inp = uses.get(c.get('tool_use_id'), ('', {}))
        t = text_of(c.get('content'))
        saved = re.search(r'Output has been saved to (\S+\.txt)', t)
        if saved:  # resultado grande: a ferramenta guardou num arquivo
            try: t = open(saved.group(1)).read()
            except OSError: pass
        if name.endswith('get_customer_workout_log') and 'Workout log retrieved' in t:
            cid = str(inp.get('consultancy_id'))
            if cid not in quero: continue
            d = json.loads(t)['data']
            if desde and str(d.get('executed_at', ''))[:10] < desde: continue
            logs.setdefault(cid, {})[d['id']] = d
        elif name.endswith('execute_sql'):
            rows = sql_rows(t)
            if not rows or not isinstance(rows[0], dict): continue
            if 'string_agg' in rows[0]: cache = rows[0]['string_agg'] or ''
            elif 'full_name' in rows[0] and 'ss' in rows[0]: sessions = rows

json.dump({'students': alunos, 'logs': {k: list(v.values()) for k, v in logs.items()},
           'manu': sessions or [], 'cache': cache}, open(out, 'w'), ensure_ascii=False)
print('registros:', {a['name']: len(logs.get(str(a['consultancy']), {})) for a in alunos})
print('alunos no Manu:', len(sessions or []), '| cache:', len(cache))
