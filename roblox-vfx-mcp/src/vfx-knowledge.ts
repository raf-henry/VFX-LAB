import { ExportableLayer } from './rbxmx-exporter.js';

export const DESIGN_RULES_DOC = `# Roblox VFX — Regras de Direção de Arte (vfx://design-rules)

Leia este documento antes do primeiro \`set_vfx_layers\`. Quando duas regras entrarem em conflito, siga esta ordem:
**1) legibilidade da jogada → 2) orçamento mobile (vfx://roblox-mobile-budgets) → 3) estética.**

---

## 0. Fluxo de trabalho obrigatório

1. **Briefing em uma linha:** tipo (impacto, projétil, aura, slash, buff, ultimate), elemento, escala em studs, duração total e ponto de origem (mão, raiz, chão, cabeça).
2. **Parta de um arquétipo** (vfx://archetypes). Não monte do zero.
3. **Escolha texturas por papel** com \`get_texture_catalog(category)\` (veja a seção 6).
4. **Prepare a cena:** \`set_scene_options({ showDummy: true, debugOverlay: true, theme: "night" })\`. Se o efeito sai do personagem, use também \`attachBone\` (RightHand, LeftHand, Head, HumanoidRootPart) e \`rigAnimation\` (punch, dash, cast).
5. **Aplique** com \`set_vfx_layers({ layers, triggerBurst: false })\`.
6. **Meça o timing** com \`get_vfx_sequence({ delaysMs: [0, 60, 150, 350, 700] })\` e depois rode \`audit_vfx\`.
7. **Itere com ferramentas macro** em vez de reescrever tudo: \`update_layer\` (uma camada), \`scale_vfx\` (tamanho e alcance), \`retime_vfx\` (ritmo), \`retheme_palette\` (cores), \`solo_layer\` (isolar um problema). Prove cada melhoria com \`compare_vfx_snapshot\`.
8. **Valide também com \`theme: "day"\`.** Só exporte com nota **A ou B** e com o checklist da seção 8 completo.

---

## 1. O que cada parâmetro vira no Roblox Studio

O \`export_rbxmx_file\` gera um Part invisível e ancorado com:
- um ModuleScript \`PlayVfx\` que dispara os bursts;
- um Attachment \`VFX_Root\` com os emitters sem forma;
- um Part próprio (soldado ao raiz) para cada camada com forma.

Projete pensando no que de fato chega ao Studio:

| Camada no lab | ParticleEmitter | Consequência prática |
|---|---|---|
| \`rate\` | \`Rate\` (partículas por segundo, contínuo) | \`rate: 0\` = camada só de burst, exportada com \`Enabled = false\`. \`rate > 0\` sai com \`Enabled = true\` e emite sem parar. |
| \`burst\` | IntValue \`EmitCount\` | O Studio não dispara sozinho: rode \`require(efeito.PlayVfx)(efeito)\`, que chama \`emitter:Emit(EmitCount)\` em cada emitter. |
| \`emitDelay\` | NumberValue \`EmitDelay\` | O \`PlayVfx\` aplica o atraso com \`task.delay\`. |
| \`speed\` | \`Speed\` de 0,8× a 1,2× | Mesma variação que o simulador usa, então o Studio reproduz o que você aprovou no lab. |
| \`spreadAngle\` | \`SpreadAngle\` (X = Y) | 0 = jato reto; 180 = esfera completa. |
| \`drag\` | \`Drag\` | Meia-vida da velocidade = 1/drag segundos (drag 4 → perde metade da velocidade a cada 0,25 s). |
| \`accelY\` | \`Acceleration\` (0, y, 0) | Partículas não sentem a gravidade do workspace; a "gravidade" é só esse valor. Negativo cai, positivo sobe. |
| \`lifetime\` | \`Lifetime\` de 0,85× a 1,15× | Mesma variação do simulador. As partículas de uma camada morrem quase juntas, então escalone as fases com \`emitDelay\`. |
| \`size\` (start/mid/end) | \`Size\`, NumberSequence em 0 / 0,5 / 1 | Em studs. |
| \`transparency\` (start/mid/end) | \`Transparency\` em 0 / 0,5 / 1 | 0 = opaco, 1 = invisível. |
| \`color\` (start/end) | \`Color\`, ColorSequence de 2 pontos | Não há cor intermediária. Para 3 tons, use 2 camadas. |
| \`squash\` | \`Squash\` constante | Se \`|squash| > 0,05\`, o export usa \`Orientation = VelocityParallel\`: a partícula se alinha à direção do movimento. **Só use com \`speed > 0\`.** |
| \`rotation\` / \`rotSpeed\` | \`Rotation\` 0..rotation (aleatório) / \`RotSpeed\` | \`rotation: 360\` quebra a repetição visual da fumaça. |
| \`additive\` | \`LightEmission\` 1 (true) ou 0 (false) | \`LightInfluence\` é sempre 0: o efeito ignora a iluminação do mapa. |
| \`shape\` + \`shapeRadius\` | \`Shape\` (box, sphere, cylinder, disc) | O emitter vai para um Part \`<Nome>_Shape\` com lado de 2 × shapeRadius, soldado ao raiz. Raio e volume batem com o lab; a orientação do plano do \`disc\` e do eixo do \`cylinder\` deve ser conferida no Studio. |
| \`lockedToPart\` | \`LockedToPart\` | As partículas seguem o emissor (auras, círculos mágicos presos ao corpo). |
| \`flipbookLayout\` / \`flipbookMode\` / \`flipbookFps\` / \`flipbookStartRandom\` | \`FlipbookLayout\` (Grid2x2/4x4/8x8), \`FlipbookMode\`, \`FlipbookFramerate\`, \`FlipbookStartRandom\` | Anima uma folha de quadros. \`oneshot\` toca a folha uma vez ao longo do lifetime (ignora o fps); \`loop\`, \`pingpong\` e \`random\` seguem \`flipbookFps\`. Veja "Flipbooks" na seção 6. |
| \`textureId\` / \`texturePreset\` | \`Texture\` | \`rbxassetid://\` passa direto. \`lib:<id>\`, \`custom:<nome>\` e \`preset:<nome>\` são trocados pelo ID cadastrado em \`texture-asset-ids.json\` (ou no parâmetro \`textureAssetIds\`). Sem ID, viram uma textura genérica do Roblox, e o export lista cada caso. Veja a seção 6. |

### Limites do simulador (o schema rejeita valores fora deles)
- \`rate\` 0–200 · \`burst\` 1–120 · \`emitDelay\` 0–5 s · \`lifetime\` 0,15–5 s
- \`speed\` 0–80 · \`spreadAngle\` 0–180 · \`drag\` 0–12 · \`accelY\` −50 a 50
- \`size\` 0–8 studs · \`squash\` −1,5 a 2,5 · \`rotSpeed\` −360 a 360 · máximo de 8 camadas

---

## 2. Anatomia temporal: 4 fases

| Fase | Janela | Função | Receita |
|---|---|---|---|
| **Antecipação** (opcional) | −0,15 a 0 s | Avisar o jogador | Partículas convergindo ou um brilho pequeno crescendo. Em habilidades com cast, dispare antes do golpe. |
| **Flash de impacto** | 0 a 0,15 s | Ler o acerto em 1 quadro | 1–3 partículas, \`additive: true\`, \`lifetime\` 0,15–0,3, \`size\` "pop" (ex.: 1 → 4 → 0), \`transparency\` 0 → 0,2 → 1. |
| **Corpo / silhueta** | 0,03 a 0,6 s | Forma e direção do golpe | Anel de choque, slash, faíscas direcionais. Defasagem de 0,03–0,06 s em relação ao flash. |
| **Dissipação** | 0,1 a 1,5 s | Cauda e peso | Fumaça \`additive: false\`, brasas lentas, \`accelY\` levemente positivo (fumaça sobe) ou negativo (detritos caem). |

**Regras de tempo:**
- O acerto precisa ser legível em **até 0,1 s**. Se o primeiro quadro da contact sheet não mostra nada forte, falta flash.
- **Duração total:** golpe comum 0,4–0,8 s · habilidade 0,8–1,5 s · ultimate até 3 s. Além disso, o efeito polui a tela em combate.
- **\`emitDelay\` entre fases: 0,03–0,1 s.** Um quadro a 60 FPS dura cerca de 0,017 s, então atrasos abaixo de 0,02 s não são percebidos.
- Nada começa antes do flash, exceto a antecipação, e a fumaça é sempre a última a morrer.
- **Contact sheet:** os \`delaysMs\` devem cobrir do 0 até a duração total. Exemplos: golpe \`[0, 60, 150, 350, 600]\`; ultimate \`[0, 150, 400, 900, 1600, 2600]\`.

---

## 3. Silhueta e forma

- **Uma forma dominante por efeito** (anel, OU corte, OU explosão radial). As outras camadas apoiam essa forma, não competem com ela.
- **Direção comunica intenção:**
  - Ataque direcionado: \`spreadAngle\` 10–35 com \`speed\` alta.
  - Área ou explosão: \`spreadAngle: 180\` com \`shape: "sphere"\`.
  - Onda no chão: \`shape: "disc"\`, \`speed\` baixa, \`accelY: 0\`.
- **Curvas de tamanho por papel:**
  - *Pop* (flash): começa pequeno, explode no meio e some no fim (1 → 4 → 0).
  - *Expandir* (anel, fumaça): cresce sempre (0,5 → 4,5 → 6).
  - *Encolher* (faíscas, brasas): só diminui (0,35 → 0,25 → 0).
- **Toda camada precisa sumir de forma suave:** \`transparency.end = 1\` **ou** \`size.end = 0\`. Sem isso, a partícula desaparece de uma vez ("pop").
- **Rastros e faíscas:** \`squash\` 1,2–2,0 com \`speed\` ≥ 15 e \`drag\` 3–6. Isso gera riscos que freiam em vez de bolinhas.
- **Alcance de uma camada:**
  - Com \`drag > 0\`: alcance ≈ \`speed / (drag × 0,693)\` studs. Exemplo: speed 28 e drag 4 alcançam cerca de 10 studs.
  - Com \`drag = 0\`: alcance ≈ \`speed × lifetime\`.
  - Use essa conta para acertar a escala antes de testar.

---

## 4. Cor, valor e contraste

- **Hierarquia 60-30-10:**
  - 60% cor do elemento saturada (corpo).
  - 30% tom escuro ou dessaturado do mesmo matiz (fumaça, contraste).
  - 10% núcleo quase branco (core).
- **A energia esfria:** \`color.end\` deve ser mais escura e mais saturada que \`color.start\` (ex.: núcleo #FFFFFF → #FFB347; corpo #FF7A1A → #B3200E).
- **Evite a "bola branca":** mantenha \`clippingPct < 8%\`. No centro, no máximo **2 camadas aditivas sobrepostas**. Se estourar:
  1. Reduza \`size.mid\` do core.
  2. Escureça \`color.end\`.
  3. Passe camadas secundárias para \`additive: false\`.
- **Fumaça nunca é cinza puro:** use uma versão escura do matiz do elemento (fogo #2B1A14, gelo #22324A, veneno #1E2A12).
- **Tema Dia:** pelo menos 1 camada \`additive: false\` com cor média ou escura para ancorar a silhueta. Partículas aditivas quase somem contra céu claro. Confira com \`theme: "day"\` e \`contrastWarning\`.
- **Nomes guiam o \`retheme_palette\`.** Ele classifica cada camada pelo nome e pelas propriedades:

| Papel | Como a camada é reconhecida |
|---|---|
| \`core\` | Nome com Core, Flash, Glow, Impact, Hit ou Nucleo |
| \`sparks\` | \`texturePreset: "spark"\`, \`|squash| > 0,7\` ou nome com Spark, Faisca, Raio ou Trail |
| \`smoke\` | \`additive: false\`, \`texturePreset: "smoke"\` ou nome com Smoke, Fumaca, Dust ou Poeira |
| \`midtone\` | Todas as outras |

Use nomes PascalCase descritivos (\`Core_Flash\`, \`Shock_Ring\`, \`Edge_Sparks\`, \`Smoke_Tail\`). Eles também viram os nomes dos ParticleEmitters no Studio.

### Paletas de partida por elemento (start → end)

| Elemento | core | midtone | sparks | smoke (additive: false) |
|---|---|---|---|---|
| Fogo | #FFF4D6 → #FFB347 | #FF7A1A → #B3200E | #FFE08A → #FF5A1F | #3A2418 → #120A06 |
| Gelo | #FFFFFF → #BFF4FF | #7FD8FF → #2F6BD8 | #E8FBFF → #6FC3FF | #2C3E5A → #101826 |
| Raio | #FFFFFF → #D9E8FF | #8FB8FF → #3D4BFF | #F2F7FF → #7A8CFF | #23264A → #0B0C1A |
| Veneno | #F4FFD6 → #C6FF5A | #7CE03A → #2E7A12 | #E2FF8A → #5FD12A | #24331A → #0C1208 |
| Sombra | #E9D6FF → #8A4DFF | #5B2A9E → #1E0B3A | #C9A6FF → #6A2BD9 | #1A1024 → #050308 |
| Sagrado | #FFFFFF → #FFF1B0 | #FFD86B → #E0A21A | #FFFBE0 → #FFC93D | #5A4A2A → #2A2214 |
| Água | #FFFFFF → #C8F2FF | #4FC3F7 → #0D5FA8 | #E0F7FF → #5AB8F0 | #1E3348 → #0A1622 |
| Vento | #FFFFFF → #E6FFF6 | #B8F5E0 → #5FBFA0 | #F0FFFA → #9EE8D0 | #3E5550 → #1A2523 |

---

## 5. Escala em studs (referência R15)

- Um personagem R15 tem cerca de **5,3 studs** de altura. Sem \`attachBone\`, o emissor do lab fica a 2,5 studs (altura do peito).
- **Bounding box alvo** (\`bboxStuds\` na telemetria):

| Tipo | Largura/altura |
|---|---|
| Golpe de mão, hit | 3–6 studs |
| Projétil (corpo) | 1,5–3 studs |
| Habilidade em área | 8–15 studs |
| Ultimate ou evento de mapa | 16+ studs |

- **Tamanho de uma partícula:** acima de 6 studs, só para anéis e ultimates. O lab aceita até 8.
- **Enquadramento:** \`framingAlert: "too_small"\` (cobertura < 3%) pede \`scale_vfx(1.3–1.5)\` ou câmera mais próxima. \`"clipped_edges"\` (vazamento > 18%) pede câmera mais longe ou \`scale_vfx(0.75)\`.

---

## 6. Texturas

**Durante o design:** use a biblioteca do lab (\`textureId: "lib:<id>"\`, 152 assets Kenney + SyphoDev + Gemini + user). Categorias por papel:

| Papel | Categorias |
|---|---|
| Core / flash | \`flares\`, \`stars\` |
| Anel de choque | \`rings\` |
| Corte | \`slashes\` |
| Faíscas e detritos | \`specks\`, \`shards\` |
| Fumaça e poeira | \`smoke\` |
| Círculo mágico | \`sigils\` (com \`shape: "disc"\`, \`speed: 0\`, \`spreadAngle: 0\`, \`lockedToPart: true\`) |
| Vórtice | \`swirls\` |
| Rachaduras e impacto no chão | \`cracks\`, \`impacts\` |
| Formas e máscaras base | \`shapes\`, \`masks\`, \`elements\` |

Use \`generate_texture\` (voronoi, spiral, burst_rays, soft_cloud, ring_energy) quando nada no catálogo servir.

### Flipbooks (texturas animadas)
Assets com o campo \`flipbook\` no catálogo (tags \`flipbook-NxN\` e \`mode-...\`) são folhas de quadros. **Sempre** copie \`flipbook.layout\` para \`flipbookLayout\`; sem isso a partícula mostra a folha inteira.

| Asset (pack \`user\`) | Layout | Modo sugerido | Uso |
|---|---|---|---|
| \`user_elements_flame_flip4x4\` | 4x4 | \`oneshot\` | Chama que nasce, cresce e se apaga (lifetime 1–2 s) |
| \`user_sigils_clock_sigil_flip4x4\` | 4x4 | \`oneshot\` | Círculo de relógio (habilidade de tempo) que surge e some |
| \`user_sigils_pentagram_sigil_flip4x4\` | 4x4 | \`loop\` 12 fps | Pentagrama/runa ativo durante um cast |
| \`user_impacts_radial_burst_flip4x4\` | 4x4 | \`oneshot\` | Estouro radial de velocidade no impacto |
| \`user_elements_lightning_flip4x4\` | 4x4 | \`loop\` 20 fps | Raio crepitando (aura elétrica, golpe) |
| \`user_shapes_kana_glyphs_flip4x4\` | 4x4 | \`random\` 8 fps | Caracteres soltos (código, magia de texto) |
| \`user_shapes_matrix_columns_flip2x2\` | 2x2 | \`random\` 10 fps | Colunas de "chuva Matrix" |

- \`oneshot\` é o padrão para efeitos com começo e fim: a animação acompanha o lifetime, então ajuste a duração pelo \`lifetime\`.
- Em \`loop\`/\`random\` com muitas partículas, ligue \`flipbookStartRandom\` para elas não piscarem em sincronia.
- \`retime_vfx\` também reajusta \`flipbookFps\` (menos em \`oneshot\`).
- No Roblox, a textura da folha deve ser quadrada (estas têm 1024 px); envie o PNG inteiro, sem recortar.

**Antes de exportar** (\`lib:\` e \`custom:\` só chegam ao Studio se tiverem um ID do Roblox):
1. Envie o PNG ao Roblox (Asset Manager ou Creator Hub) e copie o ID.
2. Cadastre-o uma vez em \`roblox-vfx-mcp/texture-asset-ids.json\` (ex.: \`"lib:kenney_smoke_04": "rbxassetid://123"\`). Todo export seguinte usa o ID automaticamente, e você continua desenhando com \`lib:\` no lab.
3. Para um ID pontual, passe \`textureAssetIds\` no \`export_rbxmx_file\`, que tem prioridade sobre o arquivo.

Se a resposta do export listar texturas genéricas (\`ATENÇÃO: ... usaram textura genérica\`), **repasse a lista ao usuário**: o efeito no Studio vai parecer diferente do lab até os IDs serem cadastrados.

**Boas práticas de textura:**
- Use 256–512 px. O Roblox reduz imagens maiores e o ganho visual é nulo em partículas.
- Fundo preto sem alpha só funciona bem com \`additive: true\`. Para \`additive: false\` (fumaça), use PNG com canal alpha.
- Deixe uma margem transparente nas bordas, para a partícula não mostrar um quadrado ao girar.

---

## 7. Erros comuns e correções

| Sintoma | Causa provável | Correção |
|---|---|---|
| Bola branca estourada | Aditivas demais no centro, \`size.mid\` alto | Reduzir \`size.mid\` do core; escurecer \`color.end\`; secundárias com \`additive: false\` |
| Golpe "mole", sem peso | Sem flash, ou flash com \`lifetime\` > 0,4 | Flash de 0,15–0,3 s e fumaça atrasada em 0,1 s |
| Faíscas parecem bolinhas | \`squash\` 0 ou \`speed\` baixa | \`squash\` 1,2–1,8, \`speed\` ≥ 15, \`drag\` 3–6 |
| Fumaça parece algodão | \`transparency.start\` 0 ou \`additive: true\` | \`transparency\` 0,5 → 0,7 → 1, \`additive: false\`, \`rotation: 360\`, \`rotSpeed\` 30–60 |
| Partículas somem de repente | \`transparency.end\` < 1 com \`size.end\` > 0 | \`transparency.end = 1\` ou \`size.end = 0\` |
| Some no tema Dia | Todas as camadas aditivas | Adicionar 1 camada escura não aditiva |
| Anel voa para longe ou fica invisível | \`speed\` > 0 em anel emitido de um ponto | \`speed: 0\`, \`burst\` 1–2, \`size\` crescente |
| Efeito igual em todo disparo | \`spreadAngle\` baixo e emissão de um ponto | Mais \`spreadAngle\`, emissor com forma (\`sphere\`/\`disc\`), \`rotation: 360\` |
| Riscos girando estranho | \`squash\` com \`speed: 0\` (VelocityParallel sem velocidade) | \`squash: 0\` nessa camada, ou dar velocidade |

---

## 8. Checklist de exportação

- [ ] \`audit_vfx\` com nota **A ou B**.
- [ ] \`clippingPct < 8%\` no tema \`night\` e \`contrastWarning: false\` no tema \`day\`.
- [ ] \`framingAlert: "ok"\` e \`bboxStuds\` dentro do alvo da seção 5.
- [ ] Contact sheet mostra o flash no primeiro quadro e, no fim da duração, só resta a cauda de fumaça.
- [ ] Toda camada termina com \`transparency.end = 1\` ou \`size.end = 0\`.
- [ ] Pelo menos 1 camada \`additive: false\`, exceto em efeitos de pura luz (raio, aura de energia).
- [ ] Nomes PascalCase descritivos.
- [ ] Nenhuma textura genérica na resposta do export, ou o usuário avisado da lista.
- [ ] Usuário informado de como disparar no Studio. O \`.rbxmx\` já traz o ModuleScript \`PlayVfx\`:

\`\`\`lua
-- efeito = o Part raiz importado do .rbxmx (ou um clone dele)
local efeito = workspace.MeuEfeito
require(efeito.PlayVfx)(efeito)
\`\`\`

Para usar em combate, clone o Part raiz, posicione-o (os Parts de forma acompanham pela solda), chame o \`PlayVfx\` e destrua o clone depois da duração total (ex.: \`game:GetService("Debris"):AddItem(clone, 2)\`).
`;

export const MOBILE_BUDGETS_DOC = `# Roblox VFX — Orçamento de Performance Mobile (vfx://roblox-mobile-budgets)

Este documento define os limites para efeitos rodarem bem em celulares de entrada, que costumam ser a maior parte do público de Roblox.
Os números abaixo são **exatamente os que o \`audit_vfx\` aplica**. Se você seguir esta tabela, a auditoria concorda com você.

---

## 1. Como o \`audit_vfx\` calcula a nota

Para cada camada visível:
- **Pico de partículas** = \`rate × lifetime + burst\`.
- **Tamanho médio** = \`(size.start + size.mid + size.end) / 3\`.
- **Overdraw da camada** = \`pico × tamanho médio²\`, uma aproximação da área de tela preenchida (fill-rate).

Somando todas as camadas:

| Nota | Overdraw total | Pico total | Avisos |
|---|---|---|---|
| **A** | ≤ 250 | ≤ 250 | 0 |
| **B** | 251–550 | ≤ 250 | 1 |
| **C** | 551–950 | 251–400 | 2–3 |
| **D** | > 950 | > 400 | 4 ou mais |

A nota é a **pior** entre os três critérios.

**Cada um destes itens gera 1 aviso:**
- Mais de 6 camadas visíveis.
- Pico total acima de 250.
- Overdraw total acima de 550.
- Todas as camadas aditivas (com 2 ou mais camadas).
- \`clippingPct\` acima de 8%.
- \`contrastWarning\` no tema Dia.
- Enquadramento ruim (\`too_small\` ou \`clipped_edges\`).

A parte de telemetria usa a **última captura**. Rode \`get_vfx_preview\` ou \`get_vfx_sequence\` **antes** do \`audit_vfx\`.

---

## 2. Orçamento por tipo de efeito

Valores por instância do efeito, com as camadas somadas:

| Tipo | Camadas | Pico de partículas | Overdraw | Duração |
|---|---|---|---|---|
| Hit comum (dispara o tempo todo) | 2–3 | ≤ 60 | ≤ 150 | 0,3–0,6 s |
| Habilidade | 3–4 | ≤ 120 | ≤ 250 | 0,6–1,5 s |
| Ultimate | 4–6 | ≤ 250 | ≤ 550 | 1,5–3 s |
| Aura contínua (fica no personagem) | 1–3 | ≤ 40 | ≤ 100 | contínua |
| Projétil (corpo + rastro) | 2–3 | ≤ 50 | ≤ 120 | voo |

**Por que hits e auras têm limite menor:** eles se multiplicam. Em um servidor com 12 jogadores usando auras e trocando golpes, 20 a 30 instâncias podem estar vivas ao mesmo tempo. Ultimates são raras e podem gastar mais.

**Teto absoluto por emissor:** \`rate × lifetime\` acima de 100 em uma camada contínua quase sempre é exagero. Prefira partículas maiores com textura melhor.

---

## 3. O que realmente pesa no celular

1. **Fill-rate (overdraw):** é o maior custo. Partículas grandes, semitransparentes e sobrepostas fazem a GPU pintar o mesmo pixel muitas vezes. O custo cresce com o **quadrado do tamanho**: uma partícula de 4 studs pesa como 16 de 1 stud. Também piora quando a câmera está perto do efeito, como acontece com golpes no próprio personagem.
2. **Fumaça grande e lenta:** é a principal vilã. Tem \`size\` alto, \`lifetime\` longo e vira uma pilha de camadas transparentes. Costuma ser a camada com maior overdraw no relatório.
3. **Quantidade de partículas:** pesa menos que o tamanho, mas conta, porque cada partícula é simulada e ordenada.
4. **Emissores contínuos** (\`rate > 0\`): custam o tempo todo, mesmo quando ninguém está olhando. Desligue (\`Enabled = false\`) quando o efeito não estiver ativo.
5. **Texturas:** muitas texturas únicas de 1024 px custam memória e tempo de carregamento. Use 256–512 px e reutilize a mesma textura entre efeitos.

O Roblox também reduz automaticamente a emissão em níveis baixos de qualidade gráfica. Projete para o efeito continuar legível com menos partículas: forma e flash fortes, sem depender de densidade.

---

## 4. Como cortar custo sem perder qualidade (em ordem)

1. **Reduza o \`size.mid\` da camada com maior overdraw**, que costuma ser a fumaça. Tirar 20% do tamanho corta cerca de 36% do custo.
2. **Encurte o \`lifetime\` das camadas de cauda** (fumaça, brasas) com \`retime_vfx\` ou \`update_layer\`.
3. **Troque quantidade por textura:** 6 partículas de fumaça bem texturizadas leem melhor que 20 lisas.
4. **Junte camadas parecidas** (duas camadas de brilho viram uma) e oculte camadas que não mudam a leitura. Teste com \`solo_layer\`.
5. **Diminua o burst de faíscas:** acima de 30–40, quase ninguém percebe diferença.
6. **\`scale_vfx(0.8)\` só em último caso.** Ele reduz o custo, mas também a presença do efeito.

Depois de cada corte, rode \`compare_vfx_snapshot\` para provar que a leitura se manteve.

---

## 5. Leitura do relatório \`perLayer\`

- Ordene mentalmente por \`overdraw\`. A camada do topo é onde você deve mexer primeiro.
- Camada com \`avgSize\` acima de 3 e \`peakParticles\` acima de 10: é candidata direta a corte.
- Camadas de faísca têm overdraw baixo mesmo com burst alto, porque são pequenas. Não são elas que derrubam o FPS.
- Se \`estimatedPeakParticles\` estiver ok e o overdraw alto, o problema é **tamanho**, não quantidade.

---

## 6. Testes mínimos antes de exportar

- [ ] \`audit_vfx\` com nota A ou B, sem avisos de pico ou overdraw.
- [ ] Orçamento da seção 2 respeitado para o tipo do efeito.
- [ ] FPS da telemetria estável durante o burst. O lab roda no PC, então isso é só um sinal grosseiro: o orçamento acima é que protege o celular.
- [ ] Efeitos contínuos têm um plano para \`Enabled = false\` quando inativos.
- [ ] Se possível, teste no Studio com o emulador de dispositivo e um celular real de entrada antes de publicar.
`;

export const ARCHETYPES_DOC = `# Arquétipos de VFX para Roblox

## Impacto / Explosão (3-4 camadas)
- \`CoreFlash\`: rate 0, burst 3, emitDelay 0, lifetime 0.25, size 1.0 -> 3.8 -> 0, texture \`glow\`, additive true
- \`ShockwaveRing\`: rate 0, burst 2, emitDelay 0.04, lifetime 0.4, size 0.6 -> 4.5 -> 6.0, texture \`ring\`, additive true
- \`Sparks\`: rate 0, burst 40, emitDelay 0, speed 26, drag 5, accelY -14, squash 1.5, texture \`spark\`, additive true
- \`Smoke\`: rate 0, burst 14, emitDelay 0.1, speed 7, drag 3.5, accelY 3, lifetime 1.3, rotation 360, rotSpeed 40, texture \`smoke\`, additive false

## Aura Speedster / Energia Contínua (2-3 camadas)
- \`CoreAura\`: rate 24, speed 2.5, spreadAngle 180, shape \`sphere\`, shapeRadius 0.9, lockedToPart true, texture \`glow\`
- \`LightningStreaks\`: rate 45, speed 16, spreadAngle 35, squash 1.6, drag 1.5, texture \`spark\`

## Corte / Slash Melee (2-3 camadas)
- \`ArcSlash\`: rate 0, burst 4, speed 3, lifetime 0.25, squash 0.6, texture \`slash\`, additive true
- \`HitGlint\`: rate 0, burst 2, lifetime 0.2, texture \`star\`, additive true
- \`EdgeSparks\`: rate 0, burst 25, speed 20, drag 4.5, squash 1.4, texture \`spark\`
`;

export interface AuditReport {
  grade: 'A' | 'B' | 'C' | 'D';
  visibleLayers: number;
  estimatedPeakParticles: number;
  overdrawIndex: number;
  warnings: string[];
  suggestions: string[];
  perLayer: {
    name: string;
    peakParticles: number;
    avgSize: number;
    overdraw: number;
  }[];
}

export function auditVfxLayers(
  layers: ExportableLayer[],
  latestTelemetry?: {
    clippingPct?: number;
    coveragePct?: number;
    contrastWarning?: boolean;
    framingAlert?: string;
    bboxStuds?: { width: number; height: number; depth: number };
  } | null
): AuditReport {
  const visible = layers.filter((l) => l.visible !== false);
  const warnings: string[] = [];
  const suggestions: string[] = [];

  let totalPeak = 0;
  let totalOverdraw = 0;
  let additiveCount = 0;

  const perLayer = visible.map((l) => {
    const peak = Math.round(l.rate * l.lifetime + l.burst);
    const avgSize = Number((((l.size.start + l.size.mid + l.size.end) / 3) || 0.5).toFixed(2));
    const overdraw = Number((peak * avgSize * avgSize).toFixed(1));
    totalPeak += peak;
    totalOverdraw += overdraw;
    if (l.additive !== false) additiveCount++;
    return { name: l.name, peakParticles: peak, avgSize, overdraw };
  });

  if (visible.length === 0) {
    warnings.push('Nenhuma camada visível ativa.');
  }
  if (visible.length > 6) {
    warnings.push(`Muitas camadas simultâneas (${visible.length}). Ideal para mobile é <= 5.`);
    suggestions.push('Combine camadas semelhantes ou oculte camadas redundantes.');
  }
  if (totalPeak > 250) {
    warnings.push(`Pico estimado de partículas alto (${totalPeak} > 250).`);
    suggestions.push('Reduza rate/burst ou diminua lifetime das camadas secundárias.');
  }
  if (totalOverdraw > 550) {
    warnings.push(`Índice de overdraw/fill-rate elevado (${totalOverdraw.toFixed(0)}). Pode causar queda de FPS no Roblox mobile.`);
    suggestions.push('Use scale_vfx(0.8) ou diminua size.mid e burst nas camadas com maior overdraw.');
  }
  if (visible.length >= 2 && additiveCount === visible.length) {
    warnings.push('Todas as camadas usam AdditiveBlending (LightEmission=1), aumentando risco de bola branca e baixa leitura no tema Dia.');
    suggestions.push('Considere adicionar 1 camada de contraste/fumaça com additive: false.');
  }

  if (latestTelemetry) {
    if ((latestTelemetry.clippingPct ?? 0) > 8) {
      warnings.push(`Estouro de brilho/clipping branco detectado (${latestTelemetry.clippingPct}% > 8%).`);
      suggestions.push('Escureça color.end, reduza size.mid ou diminua rate nas camadas aditivas.');
    }
    if (latestTelemetry.contrastWarning) {
      warnings.push('Alerta de contraste no tema Dia: partículas claras somem contra o fundo claro.');
      suggestions.push('Adicione camada escura com additive: false para ancorar a silhueta.');
    }
    if (latestTelemetry.framingAlert === 'too_small') {
      warnings.push(`Cobertura de tela muito baixa (${latestTelemetry.coveragePct}%).`);
      suggestions.push('Use scale_vfx(1.4) ou aproxime a câmera com set_camera_angle.');
    } else if (latestTelemetry.framingAlert === 'clipped_edges') {
      warnings.push('O efeito está vazando para fora das bordas da câmera.');
      suggestions.push('Afaste a câmera ou reduza a escala com scale_vfx(0.75).');
    }
  }

  let grade: 'A' | 'B' | 'C' | 'D' = 'A';
  if (totalOverdraw > 950 || totalPeak > 400 || warnings.length >= 4) grade = 'D';
  else if (totalOverdraw > 550 || totalPeak > 250 || warnings.length >= 2) grade = 'C';
  else if (totalOverdraw > 250 || warnings.length >= 1) grade = 'B';

  return {
    grade,
    visibleLayers: visible.length,
    estimatedPeakParticles: totalPeak,
    overdrawIndex: Number(totalOverdraw.toFixed(1)),
    warnings,
    suggestions,
    perLayer,
  };
}
