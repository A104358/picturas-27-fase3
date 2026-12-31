# Fase 3 — contexto e ponto de situação

Ficheiro de passagem de contexto para quem retoma o trabalho (pessoa ou agente de IA).
Lê-se primeiro; ao parar, atualiza-se a secção 6 e acrescenta-se uma entrada à secção 7.

## 1. Enquadramento

- **Fase 3 — Integração de novas funcionalidades no PictuRAS.** Facultativa, **individual**,
  5 valores. Diretrizes: *Diretrizes Fase 3, versão 1, 21/12/2026* (PDF no Blackboard).
- **Entrega:** 8 de janeiro de 2027. **Defesas individuais:** 11–15 de janeiro de 2027.
- **Objetivo:** integrar **três funcionalidades novas**, escolhidas das entregas da Fase 1 de
  outras equipas, de forma *production-ready* (robusta, não só o caso típico). O trabalho fecha o
  ciclo *funcionalidade de origem → requisito revisto → componente → teste → produção*.
- **Commit de partida (repositório oficial):** `052310226c51fa57a17101c7bd1ad795674aac95`
  (`0523102`), confirmado como `HEAD` do `main` de `picturas-um/picturas-27` a 23/12/2026.
  É o mesmo commit de base da Fase 2.
- **Repositórios:** `origin` = `A104358/picturas-27-fase3` (privado, individual);
  `upstream` = `picturas-um/picturas-27` (só leitura). Nada se sincroniza sozinho: novidades do
  oficial só com `git fetch upstream` + `git merge upstream/main` (registar no relatório).
- **Não se parte do trabalho da Fase 2** (`fase2-refactor`, com mTLS/PKI): a base é o
  repositório oficial.

## 2. Regras das diretrizes (resumo)

- **Integração, não cópia.** O código e a especificação de origem aproveitam-se, mas a
  funcionalidade final segue a arquitetura e as convenções atuais (`AGENTS.md`): ferramentas
  polimórficas (imagem e vídeo sempre que possível), worker de vídeo próprio, regras de ordem do
  pipeline (e.g., extração de fotogramas sempre no fim), armazenamento atual. Identificar o que foi
  reaproveitado, adaptado ou reescrito e **creditar a equipa de origem** (`AUTHORS.md`).
- **Production-ready:** validação de entradas, erros e falhas parciais, limites e quotas por
  perfil, ficheiros grandes ou inválidos, configuração sem segredos no código, documentação
  atualizada.
- **Coerência:** cada funcionalidade funciona no pipeline e no lote, com regras claras de tipos de
  media e combinações; **sem regressões** em imagem e vídeo.
- **Complexidade adequada:** operações triviais ou de suporte não contam; uma funcionalidade que só
  estenda ligeiramente uma existente também não.
- **IA documentada e validada:** ferramentas, skills, tarefas, validação e evidência (commits),
  no relatório e no código. Na defesa é preciso explicar **qualquer** parte do código.

Por funcionalidade: (1) revisão da especificação (só o delta face à origem, com RNF verificáveis);
(2) decisões arquiteturais e integração; (3) implementação assistida por IA; (4) testes
automáticos (unitários, integração, e2e quando fizer sentido; erros e limites; regressão);
(5) preparação para produção (variáveis de ambiente, recursos, health checks, compose, logs,
`README.md`, `AGENTS.md`).

### Relatório (curto, centrado no delta)

Capa (nome, número, commit de partida, versão entregue); 1 Introdução; 2 Funcionalidades
escolhidas (tabela: funcionalidade, equipa/UC de origem, reaproveitado/adaptado/reescrito, estado);
3 Requisitos; 4 Arquitetura e integração (vista de componentes, DA-nn, diagrama de sequência,
regras de pipeline/lote); 5 Preparação para produção; 6 Implementação assistida por IA; 7 Testes e
rastreabilidade (matriz requisito → componente → teste → resultado); 8 Conclusão; Anexos
(execução da solução e dos testes).

**IDs:** `PLx-Gy/UC-VID-nnn` (origem), `UC-F3-nn` (caso de uso revisto), `REQ-F3-{FUNC}-nnn`
(requisito; IDs nunca se reutilizam), `DA-nn`, `TST-{FUNC}-nn`.

### Entregáveis

`doc-integracao.pdf`; `src-doc-integracao.zip` (fonte do relatório, e.g., Typst);
`solucao-integracao.zip` (repositório com `.git`, sem `node_modules` nem artefactos gerados);
evidências de IA (e.g., `.claude/skills/<skill>/SKILL.md`, instruções, prompts relevantes);
instruções de execução (anexo e/ou README).

## 3. Material de origem (Fase 1)

- **Zip:** `C:\Users\Utilizador\Downloads\picturas-27-fase1.zip` (≈210 MB, 22 equipas). Contém
  `catalogo.csv`, `_partilhado/yolov5su.pt` e, por equipa, `doc-ext-requisitos.pdf` (relatório),
  `solucao-ext-mvp/` (código, sem `.git`) e `alteracoes-face-base.md`.
- **Não redistribuir nem publicar** (pedido do README do zip). Não copiar o zip nem os relatórios
  para este repositório; referenciar.
- As soluções foram feitas sobre a base `781a63e` (a maioria) ou `f3cad52`, não sobre a atual.
- O estado de implementação de cada caso de uso confirma-se no relatório da equipa
  (cap. 3.1 e 7.3) e no código.

## 4. Funcionalidades candidatas (triagem de 23/12/2026)

Triagem feita só pelas listas `alteracoes-face-base.md` e pelo código; **os relatórios ainda não
foram lidos**.

| Funcionalidade | Origem | Código encontrado |
|---|---|---|
| Tratamento de cor com LUTs | **PL3-G7/UC-VID-005**; PL1-G7/UC-VID-002 | PL3-G7: `Tools/video/cube.py` (leitura `.cube`) e `color()` com `lut3d` em `Tools/video/operations.py`. PL1-G7: sem código de LUT visível |
| Sobrepor texto | **PL3-G7/UC-VID-004** | PL3-G7: `text()` em `operations.py` (blocos com tempo/cor/posição, via ASS/libass) |
| Anonimizar rostos | **PL2-G5/UC-VID-004**; PL2-G6/UC-VID-003 | PL2-G5: `Tools/blur_faces/` (YuNet ONNX, `blur_faces_rules.py`, testes Python e `projects/test/blurFaces.test.js`). PL2-G6: `Tools/privacy_blur/privacy_blur.py`, sem testes |
| Gerir o áudio (alternativa) | PL3-G5/UC-VID-007 | `Tools/video_audio/`, validação/erros e testes de contrato; só vídeo |
| Pan & crop (alternativa) | PL3-G7/UC-VID-002 | `crop()` com keyframes interpolados |
| Transição (não recomendada) | PL1-G7/UC-VID-003 | `xfade` simples num `videoService` à parte |

**Escolha proposta:** LUTs + texto + anonimização de rostos.

- As três são **polimórficas** (imagem e vídeo) e funcionam fotograma a fotograma, como o worker
  de vídeo atual (um decode, efeitos PIL, um encode).
- Encaixam sem partir a arquitetura: `PIL.ImageFilter.Color3DLUT` serve a ferramenta de imagem e
  `Tools/video/effects.py`; o texto faz-se com `ImageDraw` nos dois; os rostos usam o detetor
  YuNet (OpenCV) por fotograma ou por imagem.
- A PL3-G7 implementou com filtros do ffmpeg noutra arquitetura: há que adaptar, não copiar.
- A anonimização dá complexidade; texto e LUTs equilibram o risco.
- Evitar: concatenar/transições (exigem várias entradas e partem o modelo de pipeline por media),
  marca de água em vídeo e conversões simples (extensões ligeiras do existente).

## 5. Plano e calendário

| Datas | Trabalho |
|---|---|
| até 26/12 | Ler os relatórios da PL3-G7 e da PL2-G5 (cap. 3.1, 7.3 e casos de uso); confirmar a escolha |
| 27/12 – 3/1 | Uma funcionalidade de cada vez (~2–3 dias cada): especificação revista, DA, implementação, testes |
| 4/1 – 6/1 | Preparação para produção e regressão de imagem e vídeo |
| 6/1 – 8/1 | Relatório e entregáveis |

## 6. Ponto atual (atualizar ao parar)

| Campo | Valor |
|---|---|
| Estado | Cor/LUTs fechada e no `main` (`docs/fase3-cor.md`); texto implementado e testado em imagem e vídeo no computador do autor (`docs/fase3-texto.md`) |
| Próximo passo | Integrar o texto no `main`; depois, anonimização de rostos (PL2-G5/UC-VID-004) |
| Material | O zip da Fase 1 não está no repositório; uma sessão nova na cloud precisa que seja anexado outra vez |
| Decisões tomadas | Base = repositório oficial `0523102`; repositório individual privado; funcionalidades = cor/LUTs, texto e anonimização de rostos |
| Atualizado em | 2026-12-31 |

## 7. Diário (só se acrescenta)

### 2026-12-23 — preparação
- Lidas as diretrizes da Fase 3 e o README/catálogo do zip da Fase 1.
- Triagem das funcionalidades candidatas (secção 4).
- Criado `A104358/picturas-27-fase3` a partir do oficial (`0523102`), com `upstream` para o oficial.
- Ferramenta de IA: Claude Code (app desktop), numa sessão iniciada no repositório da Fase 2.

### 2026-12-27 — linha de base dos testes
- Leitura dos relatórios não feita: o zip da Fase 1 não está acessível na sessão cloud.
- Testes existentes a passar antes de qualquer alteração: 74 em `Tools/video/tests` (pytest) e
  8 em `projects/tests` (`npm install` e `node --test tests/*.test.js`, em `projects/`).
- Aplicação completa (Docker Compose) não executada.

### 2026-12-27 — escolha confirmada e cor/LUTs
- Zip anexado e lidos os casos de uso PL3-G7/UC-VID-004, PL3-G7/UC-VID-005 e PL2-G5/UC-VID-004.
  O autor confirmou as três funcionalidades: cor/LUTs, texto e rostos.
- **Texto (PL3-G7/UC-VID-004), a rever:** até 20 blocos no perfil Registado, sem limite no Premium;
  SRT/VTT em UTF-8; faixa de legendas separada só no Premium; fonte de recurso para carateres em falta;
  exige conta. Falta definir o tempo nas imagens e a fronteira com `subtitles`.
- **Rostos (PL2-G5/UC-VID-004), a rever:** YuNet com deteção a cada 3 fotogramas, que pode deixar um rosto
  visível até 2; intensidade 1–10, margem 0–100 %; aviso quando não há rostos; exige conta. A origem
  não trata imagens, não combina com outras ferramentas e não mediu a taxa de deteção.
- Cor/LUTs implementada. Testes: 42 (`Tools/color_grade`), 78 (`Tools/video`), 16 (`projects`), 3 ponta a
  ponta com os serviços reais, e a interface num navegador (importar, pré-visualizar, aplicar).
- O teste no navegador encontrou dois defeitos, corrigidos: o LUT importado não aparecia na lista e a
  seleção perdia-se ao recarregar o projeto.
- **Por fazer:** construir as imagens Docker do projeto. Na sessão cloud o repositório Debian está bloqueado,
  por isso os serviços correram com o código montado em contentores genéricos.

### 2026-12-27 — teste no computador do autor
- As imagens Docker necessárias à cor construíram e arrancaram no Windows; a pré-visualização em sépia está correta.
- Dois defeitos da base na importação de `.zip`, corrigidos no frontend: no Windows o ficheiro era ignorado
  sem aviso (tipo MIME `application/x-zip-compressed`), e os vídeos dentro do zip eram descartados.
  Passa a contar a extensão e há um aviso quando não há nada para importar. Verificado num navegador.
- Terceiro defeito da base, corrigido: ao aplicar sem operações diárias suficientes, a interface mostrava um
  erro genérico em vez de "Limite diário atingido". O mesmo texto genérico escondia também os conflitos de versão (409).
- Defeito da cor encontrado pelo autor e corrigido: ao importar um LUT, abrir a janela de ficheiros fechava o painel
  e o ficheiro perdia-se sem erro. Não apareceu nos testes na cloud porque `frontend/Dockerfile` não copia o
  `bun.lockb`: a imagem instala versões mais recentes (menu do Radix 2.3.3, que fecha ao perder o foco) do que
  as do ficheiro (2.1.4). A partir daqui, testar o frontend com instalação sem lockfile.
- **A decidir na preparação para produção:** copiar o `bun.lockb` no Dockerfile, para construções reprodutíveis.

### 2026-12-30 — texto e legendas
- Cor/LUTs aceite pelo autor (filtros e LUT, em imagem e vídeo) e integrada no `main` pelo PR n.º 1.
- Texto implementado: ferramenta `text_overlay`, worker de vídeo, regras no `projects`, editor e importação SRT/VTT.
- Testes: 40 (`Tools/text_overlay`), 91 (`Tools/video`), 42 (`Tools/color_grade`), 22 (`projects`), 4 (legendas) e 5 ponta
  a ponta. Verificado num navegador: criar, importar, recusar, pré-visualizar e aplicar.
- **Por fazer:** construir as imagens novas, `text_overlay_tool` e `video_tool`, que passam a instalar `fonts-symbola`.

### 2026-12-31 — teste do texto no computador do autor
- Vídeo de 6 s com um título acentuado e um SRT de duas legendas: texto, estilo e tempos corretos no MP4 final,
  com o áudio mantido. A imagem nova do `video_tool` fica assim confirmada.
- Imagem JPEG no mesmo projeto: título correto, partido em duas linhas por falta de largura, e sem as legendas, que
  pertencem só ao vídeo. A imagem do `text_overlay_tool` fica também confirmada.
