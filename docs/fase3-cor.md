# Fase 3 — Tratamento de cor (LUTs)

Origem: **PL3-G7/UC-VID-005** (Aplicação de filtros de cor). Só se descreve o que muda face à origem.
Matéria-prima para as secções 2 a 7 do relatório.

## 1. Caso de uso revisto — UC-F3-01 Aplicar tratamento de cor

| Aspeto | Origem | Fase 3 | Porquê |
|---|---|---|---|
| Tipos de media | Só vídeo | Imagem e vídeo, com o mesmo resultado | Ferramentas polimórficas da base |
| Combinação | Operação isolada, cria nova versão do vídeo | Passo do pipeline, aplicado ao lote | Modelo de pipeline por projeto |
| Brilho, contraste, saturação | Dentro da ferramenta | Retirados | Já são ferramentas próprias |
| Gama, filtros, intensidade | Sim | Sim; a intensidade também se aplica ao LUT | Uma só regra para todos os filtros |
| Grelhas `.cube` | 17, 33 e 65 | 2 a 65 | 32 e 64 são comuns |
| Valores fora de [0, 1] | Recusados | Até 0,1 fora são limitados; além disso, recusados | LUTs reais ultrapassam ligeiramente; 0–255 continua a ser erro |
| Pré-visualização | WebGL no cliente; LUT e gama por fazer | No servidor, pelo mesmo código do resultado | Fiel por construção e completa |
| Resolução de saída por perfil | Redução à escala | Limites no carregamento | Regra já existente na base |

**Fluxo:** o utilizador escolhe um filtro ou importa um `.cube` (Premium), ajusta a intensidade e a
gama, pré-visualiza, guarda e aplica. **Regras:** só o Premium importa LUTs; um LUT do projeto pode ser usado
por quem tenha permissão de edição; um LUT em uso não pode ser apagado; em vídeo, conta como uma operação.

## 2. Requisitos e rastreabilidade

Testes: `PY` = `Tools/color_grade/tests/`, `VID` = `Tools/video/tests/test_color_grade.py`,
`JS` = `projects/tests/color-grade.test.js`, `E2E` = `tests/e2e/color-grade.test.mjs`.

| Requisito | Descrição | Origem | Componente | Teste | Resultado (27/12) |
|---|---|---|---|---|---|
| REQ-F3-COL-001 | Aplicar um de 4 filtros predefinidos a todas as imagens e vídeos do projeto | COL-007, 010 | `color_grading.py`, `color_grade`, `video_tool` | PY, VID, E2E | Passa |
| REQ-F3-COL-002 | Intensidade de 0 a 100 %: 0 não altera, 50 é a média (±3 níveis em 255) | COL-007 | `color_grading.py` | PY | Passa |
| REQ-F3-COL-003 | Gama de 0,1 a 3, aplicada antes do filtro | COL-008 | `color_grading.py` | PY | Passa |
| REQ-F3-COL-004 | Importar LUT 3D `.cube`, só para Premium | COL-002 | `projects`, `api_gateway`, frontend | JS, E2E | Passa |
| REQ-F3-COL-005 | Recusar `.cube` inválido ao importar, indicando a causa | COL-009 | `projects/utils/colorGrade.js` | JS, PY, E2E | Passa |
| REQ-F3-COL-006 | Limitar cada LUT a 16 MB e cada projeto a 10 LUTs (configurável) | Novo | `projects` | JS (número), E2E (tamanho) | Passa |
| REQ-F3-COL-007 | Impedir apagar um LUT em uso | Novo | `projects` | JS, E2E | Passa |
| REQ-F3-COL-008 | Combinar com as outras ferramentas, pela ordem do pipeline | Novo | `projects`, `video_tool` | VID, JS, E2E | Passa |
| REQ-F3-COL-009 | Recusar parâmetros desconhecidos, incluindo caminhos de ficheiros | Novo | `projects/utils/colorGrade.js` | JS, E2E | Passa |
| REQ-F3-COL-010 | Manter a transparência das imagens; áudio, duração e fps dos vídeos | COL-010 | `color_grading.py`, `video_tool` | PY, VID | Passa |
| REQ-F3-COL-011 | Erro do worker chega ao utilizador, sem deixar resultado parcial | Novo | `ToolMSG.send_error`, `video.py` | PY, VID | Passa nos workers; não provocado ponta a ponta |
| REQ-F3-COL-012 | Processar 1080p a 25 fps em ≤ 3× a duração do vídeo | Novo | `video_tool` | Medição manual | 1,8× (6 s em 10,8 s; 4 CPU) |

## 3. Decisões de arquitetura

- **DA-01 — Tudo é um LUT.** Os filtros predefinidos e os `.cube` são compilados num
  `PIL.ImageFilter.Color3DLUT`. Um só caminho de código, compilado uma vez por vídeo. A mistura com a
  identidade faz a intensidade sem custo por fotograma. Alternativa rejeitada: filtros do ffmpeg, como na origem,
  que obrigariam a duas implementações.
- **DA-02 — Código partilhado em `Tools/utils/color_grading.py`.** A imagem e o vídeo importam a mesma
  função, em vez de duplicar o efeito em `effects.py`, como acontece com os efeitos da base.
- **DA-03 — O LUT pertence ao projeto.** O ficheiro fica no S3 (`src`) e o pipeline guarda só o `lutId`.
  Um LUT de 65³ tem vários MB: dentro dos parâmetros iria para o Mongo, para os eventos de coedição e
  para cada mensagem.
- **DA-04 — `lutId` passa a caminho só no envio.** O `projects` copia o LUT para o volume partilhado **antes de
  debitar operações**. O cliente nunca indica caminhos.
- **DA-05 — Validação dupla.** Ao importar (JavaScript, para responder logo) e no worker (Python, que
  não confia na mensagem e falha antes de descodificar o vídeo).
- **DA-06 — `ToolMSG.send_error`.** Método novo com o `correlationId` certo. As ferramentas antigas não
  foram alteradas (problema conhecido, em `AGENTS.md`).

## 4. Reaproveitado, adaptado e reescrito

- **Reaproveitado:** requisitos, lista de filtros, matriz do sépia e limites da gama.
- **Adaptado:** regras do `cube.py`, alargadas e com leitura dos valores (a origem só validava).
- **Reescrito:** aplicação da cor (ffmpeg → PIL), filtro cinematográfico (aproximação própria),
  armazenamento, API e interface.

## 5. Limitações

- Assume Rec.709/sRGB; vídeo Log não é normalizado (igual à origem).
- Um preset com LUT só funciona no projeto do LUT; noutro é recusado com uma mensagem.
- A interpolação é trilinear; outros editores podem usar tetraédrica, com diferenças ligeiras.
- O registo público aceita `type: "premium"`, defeito da base que permite contornar qualquer regra Premium.
