# Manu Team — guia para o Claude

App PWA do personal Emanuel Monteiro (Consultoria Online + Personal Presencial).
O usuário escreve em português: responda em português, de forma curta.

## Stack e fluxo
- React 19 + TypeScript + Vite + Dexie (IndexedDB, offline-first) + Supabase (sync e storage). Deploy automático na Vercel (manu-gorila-team.vercel.app) a cada push.
- Branch `main`. **Pode dar commit e push depois de cada mudança** (já autorizado).
- Antes de subir: `npx tsc -b` (o `tsc --noEmit -p .` não confere o app), `npx vitest run` e `npm run build`.
- Migrações do Supabase em `supabase/` (numeradas; também somadas em `supabase/setup_completo.sql`). O token de gerenciamento antigo não vale mais: não peça nem guarde tokens.
- Nunca colocar dados reais de alunos (nome, saúde, telefone) no repositório: testes e simulações com dados inventados.

## Onde fica cada coisa
- PDFs dos alunos: `src/pdf/templates.ts` (Semana × Semana, Mês × mês, Resumo do mês, Treino do dia, Uma semana) e `src/pdf/charts.ts`.
- Métricas (séries, séries pesadas, kcal por MET, fases): `src/engine/metrics.ts`; cardio: `src/engine/cardio.ts`.
- Dados dos relatórios: `src/data/reportData.ts` (expansão ABCDA, treinos executados) e `src/data/repo.ts` (weekPoints, fases).
- Consultoria (gerador do próximo ciclo, choque, níveis, 1ª semana): `src/consultoria/`.
- Agenda do Painel: só lê o Google Agenda (link iCal secreto, guardado no aparelho) pelo proxy `api/ics.js` (Vercel Function); leitura em `src/domain/gcal.ts`.
- Telas: `src/ui/pages/` e `src/ui/components/` (StudentTabs, NextCycle, CopyWeek, InPerson, CardioPanel, NutritionPanel, SessionEditor).
- Ciclo de cada aluno da consultoria: `src/domain/cycle.ts` (puro) e `studentCycle`/`cycleDow`/`setStudentCycle` em `src/data/repo.ts`. Testes em `src/__tests__/cycle.test.ts`.
- Cores: tokens no topo de `src/index.css` (claro, escuro e as paletas Petróleo/Grafite/Azul ardósia); paletas em `src/ui/palette.ts` (a escolhida vira as cores da marca, usadas nos PDFs). Não use cor fixa (#hex) nas telas: use as variáveis.

## Regras do produto (decididas pelo Emanuel)
- PDFs **técnicos, didáticos e clean**: o aluno precisa perceber a evolução pelo visual. O mínimo de texto, **sem frases motivacionais**.
- **Nunca mostrar nome de método para o aluno** (drop, bi-set, rest-pause…). Métodos só aparecem para o treinador.
- Não usar "superior/inferior"; nos grupos musculares, só o músculo principal.
- **Repetições antes do kg** em tudo (ex.: 10 × 40 kg).
- Consultoria: sem comparação ou lista de músculos nos PDFs (exceção: no "Treino a treino" do Semana × Semana, cada treino leva o nome dos músculos principais e é comparado com o treino da semana anterior de mesmo foco); sem gramas de gordura; sem "equivalente em caminhada".
- Nomes das fases: "Fase de consolidação", "Base e controle técnico", "Pico de estímulo". Semana regenerativa deve ficar evidente ("redução planejada de volume"), sem a frase "não é perda de treino".
- Manter o termo "mais intensidade".
- **Séries por músculo = contagem fracionada (Pelland et al. 2024)**: principal = 1, cada sinergista = 0,5 (`RULES` em `src/engine/exerciseSeed.ts`, com a fonte de cada regra; isolados só o principal). Exceções só com estudo de hipertrofia (ex.: agachamento não soma posterior, Kubo 2019). Não usar EMG para pesos (não prevê hipertrofia). Exceção decidida pelo Emanuel: **uma "Paralelas" só** (livre, assistida, para peito/tríceps são apelidos) que conta **peito 1 + tríceps 1** + ombro 0,5; paralela no banco = só tríceps. Outras decisões dele: búlgaro = quadríceps 1 + glúteo 1 + adutores 0,5; afundo/passada/subida = quadríceps 1 + glúteo 0,5 + adutores 0,5; remada = costas 1 + bíceps 0,5 + ombro (deltoide posterior) 0,5; pullover com halter = peito 1 + costas 0,5; elevação pélvica = só glúteo; supino e desenvolvimento seguem a regra A (tríceps 0,5).
- **"Por lado" é manual** (decisão do Emanuel: o mesmo exercício pode ser por lado ou não, ex.: desenvolvimento com halteres × no cabo). O app só repete o que foi marcado da última vez e o "Conferir" avisa se mudou.
- **Evolução de carga = gráfico de linha** (aprovado pelo Emanuel): um ponto por semana com a maior carga escrita no ponto, data embaixo, ponto da maior carga preenchido e o ganho no canto ("▲ +8 kg"). Modelo: "Evolução de carga" do Resumo do mês presencial (`templateC`).
- **Pergunte antes de mudar o layout** ou propor algo grande, com exemplos de opções.
- **Mudança visual (PDF, gráfico, tela): gere a prévia, mande a imagem e só suba depois do ok do Emanuel.** Prévia = branch separada (a Vercel gera o link); a `main` publica direto para os alunos.
- Telas clean: pouco texto, um caminho só para cada ação (excluir aluno só na ficha; colar WhatsApp no topo da Consultoria e em cada aluno), Painel só com o que é do dia.

## Ciclo de cada aluno (consultoria)
- A semana do aluno começa no dia do **primeiro treino colado** (ex.: começou quarta 02/12 → semanas quarta a terça). Fica gravado como `ciclo:AAAA-MM-DD` na tabela `followups` e pode ser mudado na ficha ("Ciclo"). Alunos antigos (treinos gravados na segunda) seguem de segunda a domingo. Presencial não muda (segunda).
- Treino colado fica com a data do início do ciclo ("Semana de 02/12"). Nos 2 últimos dias do ciclo, a próxima semana a colar já é a seguinte.
- Troca = último dia do bloco: início + 7/14/28 dias começa o treino novo, a troca é a véspera (ciclo de segunda → domingo; de quarta → terça). Avisos: faltam 2 dias, falta 1 dia, troca hoje, atrasada X dias. `syncChangeDates` atualiza sozinho pelo último treino colado.
- **Correção não mexe na contagem**: substituir/colar de novo uma semana troca o treino, mas a data do ciclo e a troca continuam.
- Relatórios e comparações usam o ciclo do aluno (Comparar semanas, Uma semana, Resumo do mês, Evolução semanal, fases, quadradinhos, "repetiu o de dd/mm?"). Mês × mês continua por mês do calendário.
- Repetir treino é manual: link "repetir por mais uma semana" no ciclo atual (copia o treino para o ciclo seguinte e a troca anda +7).
- **Check-in**: o completo aparece no Painel **2 dias antes da troca de cada aluno** (ciclo de segunda: sexta); o rápido (quinzenal/mensal) 7 dias depois da entrega. Chave por ciclo-semana (`f:`/`q:` + início da semana do ciclo).

## Cargas do Prime (consultoria)
- Os treinos são montados no Prime (Claude Code); o aluno registra as cargas lá. O Manu só gera gráficos e PDFs.
- Importação: `src/prime/primeImport.ts` (regras e testes em `src/__tests__/primeImport.test.ts`) + executor `scripts/prime-import.ts` (`npx tsx scripts/prime-import.ts entrada.json saida/` → `relatorio.txt` para conferir e `import.sql` para rodar no Supabase). A entrada fica fora do repositório (tem dados de alunos). Nomes do Prime que o cache não reconhece: `src/prime/primeAliases.ts`.
- Regras: semana com treino do Manu da mesma ficha → só entram as cargas (o treino do Manu manda); semana sem treino → cria a semana pelo registro do Prime, com a chave e o nome do exercício do Manu quando é a mesma ficha (o gráfico liga as semanas); séries a mais no começo = aquecimento; carga 0 = não preenchida; registro vazio não entra; nota 1–5 do Prime não vira PSE; ficha do Prime diferente da do Manu na mesma semana e letra → não mistura (o relatório avisa). Liga pela ficha, não pela letra (as letras e os nomes mudam entre os apps; treino livre do Prime não tem letra).
- O Prime já tem evolução de carga por exercício (aba Progresso) e PDF; o Manu entra com o que o Prime não tem: Semana × Semana, Mês × mês, fases, séries por músculo.
- Mapa Prime → Manu: cliente "X MT" no Prime = aluno X no Manu (a grafia pode diferir um pouco: confira pelo nome).

## Comparações (alunos quinzenais e mensais)
- Cada vez menos alunos semanais. Ao comparar, primeiro ver se a ficha mudou: quais exercícios coincidem entre os treinos (mesma chave) e quais evoluíram; os que entraram ou saíram ficam fora da comparação de carga (`compareSameFicha` em `src/prime/primeImport.ts`).
- Mesma ficha por várias semanas = análise mais concreta: comparar treino a treino da mesma letra/ficha, exercício por exercício.

## Análise de técnica (`public/analise-tecnica/`)
- **Versão de referência: branch `analise-melhor-versao` (commit e588b6e, não alterar)** (decisão do Emanuel: a melhor até hoje). Referências novas (Instagram, outros apps) só **acrescentam**: não trocar nem afrouxar o que já funciona. Antes de subir qualquer mudança, comparar com essa versão nos mesmos vídeos; se piorar, não sobe.
- Não mostrar "não deu para ver"/"não medido". Dicas para o treinador ficam só no relatório, nunca no vídeo do aluno. Nada de linha na lombar.
- Cores: verde certo, amarelo perto do limite, vermelho erro, branco sem medida no momento. Repetição reprovada nunca termina em verde nem em "Certo".
- Peso: ponto azul no **centro da anilha** com rastro (`anilhaVideo.js`: vídeo inteiro; vale a anilha que sobe e desce com o aluno). A mão só vale quando não há anilha no vídeo.
- Terra e sumô: "quadril antes do peito" = tronco deitando mais de 6° na saída do chão (`saidaDoChao` em `vista.js`). Quadril no topo: 165° terra, 160° stiff.
- Leitura no recorte em volta do aluno (`detectPerto` em `app.js`). Limpezas contam **segundos**, não quadros (celular rápido lê 30/s, lento 10/s): testar nas duas velocidades.
- Supino novo está só na branch `previa-supino`, aguardando decisão.
- **Não medir nem acusar barra torta/desnível da barra** (decisão do Emanuel, 25/12: de frente, o ângulo da câmera já inclina a barra e gera alarme falso).
- De frente: o ponto azul vai no centro das **duas anilhas** (`anilhaDoLado`), sem desenhar o começo enquanto o corpo está embolado (`escondeInicio`). Na diagonal com a anilha de perto cortada, vale a do outro lado (`achaAnilha` com `esc`), só para mostrar. Terra/sumô: corpo "dobrado" por leitura ruim é refeito entre leituras boas (`desdobra`) e não serve para acusar nem para dizer "Certo".
- **Imagem do relatório** (modelo aprovado pelo Emanuel em 25/12): foto + correção, por repetição, caminho da barra com as fases (trecho do erro em vermelho), tempos (ida, pausa, volta) e 4 fotos das fases. Fases em `fases.js` (altura da carga; ângulo quando ela não sobe e desce); as cores das fotos são as mesmas do vídeo anotado.
- Na diagonal, escolha apertada da anilha (`nota` < 0,6) é conferida em outros quadros, para não pegar a anilha do outro lado.
- **Elevação lateral unilateral (cross)** = `elevacaouni`: conta e corrige só o braço que sobe (`bracoQueSobe` em `deitado.js`); o outro segura a torre e, na média dos dois, travava a contagem em 0. Altura medida pela horizontal (90° = cotovelo na linha do ombro), porque o tronco pode estar inclinado. Limites: cotovelo 75° a 100° (até 104° = perto do limite, amarelo; vale também na elevação com dois braços), mão até 20° acima do cotovelo, cotovelo aberto ≥ 130°. Quem escolhe "Elevação lateral" e faz com um braço só passa sozinho para ela.
- **Nenhuma repetição feita é descartada na frente do aluno** (decisão do Emanuel, 26/12: desmotiva). Nas imagens do aluno: "feitas", nunca "incompleta"; repetição com erro leva "!" laranja (ajustar), não ×. Nas elevações laterais, subida curta conta (com ajuste de altura) e a última conta mesmo se o aluno já larga o peso na descida (`curta` e `solta` em `engine.js`).
- **Afundo** = `afundo` e **hack invertido** = `hackinv` (29/12): contam pelo ângulo do joelho na imagem, não pela coxa (no afundo a coxa da frente já sai inclinada em pé e a contagem ficava em 0). Afundo mede a perna da frente (`pernaDaFrente`): coxa a até 25° da paralela, tronco até 15° a mais que no começo da série, calcanhar apoiado (medido contra a ponta do pé, por causa da câmera na mão). Hack invertido: tronco inclinado é normal; erro é deitar 4° ou mais na subida em 2 de 3 repetições (`troncoSubindo`, `confirmaSeguidas`). Joelho entrando (de frente) ainda não existe nesses dois: falta vídeo de frente para calibrar. O búlgaro continua separado.
- Topo do vídeo: exercício e repetições feitas. O limite de 1:00 só aparece nos 10 s finais da gravação.
- Gravação ao vivo: as fotos viram arquivo na hora (`guardaFoto`), porque o Android apaga canvas da memória; as 4 fotos das fases vêm da fila de quadros (`guardaQuadro`), copiados do canvas da tela antes do desenho (o vídeo da câmera já andou).
- Vídeo enviado sem exercício: não perder o vídeo, só pedir o exercício (`pedeExercicio`). Vídeo corrigido é salvo sozinho no celular (download) e no histórico; sair do app durante a geração pausa e continua na volta.
- **Página do aluno** (29/12): cada linha diz a forma correta (`certo` em `engine.js`: "Calcanhar no chão", "Descida controlada"), nunca o que é medido nem termo técnico. Ritmo: "Desça mais devagar", nunca "em 2 tempos"/"3 tempos" (decisão do Emanuel: não é didático).
- Dica "Descida rápida desde a 1ª repetição" (`voltaRapida` em `vista.js`): só em "Dicas para você"; fora do terra, sumô e push press.
