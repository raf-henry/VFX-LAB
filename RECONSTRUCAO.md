# Reconstrução — V1.0.0 Original Gemini

## Origem e preservação
Reconstrução em 01/12/2026 a partir dos três TXT recuperados da conversa indicada. A pasta de destino estava vazia na inspeção inicial. `reference/` contém os três TXT; `reference/original/` preserva os arquivos extraídos antes das correções. A instalação final confere novamente cada arquivo e recusa substituir conteúdo diferente.

- `projeto_completo_roblox_vfx_lab_3d_mcp.txt`: 19 arquivos (instalação, Angular, MCP e exportadores).
- `hist_rico_da_conversa_roblox_vfx_e_building (1).txt`: classes completas `ThreeInstancedRenderer` e `ParticleEngine3D`, seção 6.
- `hist_rico_da_conversa_roblox_vfx_e_building.txt`: contexto histórico; não usado para inventar funcionalidades ausentes.
- Os simuladores HTML 2D do histórico não fazem parte da aplicação 3D reconstruída; permanecem disponíveis no TXT de referência.

## Alterações
- Acrescentados `angular.json`, `tsconfig.json` e `tsconfig.app.json`: build, servidor local, estilos Tailwind e carregamento de Zone.js.
- TypeScript do frontend limitado a `~5.8.3`, compatível com Angular 19.2 resolvido na instalação. Arquivos lock registram versões efetivas.
- Substituído spread de objetos nas expressões de cor do template Angular por propriedades explícitas, preservando as duas cores.
- Sincronização de camadas antes de emitir burst: o preset Explosão e SET_LAYERS com triggerBurst usam as camadas novas.
- WebSocket limitado a `127.0.0.1`; ponte Angular usa o mesmo endereço.
- Instalador Windows usa `$PSScriptRoot`, verifica códigos de saída do npm, compila ambos os projetos e preserva configuração MCP local existente. Usa npm.cmd para evitar dependência da política de execução de npm.ps1.
- Adicionados `.gitignore` e configuração MCP com caminhos reais. Nenhuma configuração de cliente de IA foi alterada automaticamente.

## Execução no Windows
Recomendado: Node.js 22 LTS. Nesta máquina os testes foram executados com Node.js 25.9.0 e npm 11.13.0; Angular emite aviso porque Node 25 não é LTS.

Na pasta do projeto:

```powershell
.\install.ps1
cd roblox-vfx-frontend
npm.cmd start
```

Abra http://127.0.0.1:4200. O editor funciona com MCP offline. Para integrar uma IA, copie a entrada de `mcp-config.local.json` para a configuração MCP do cliente escolhido; ele inicia o servidor via stdio. Não inicie duas cópias na porta 8765. `npm.cmd start` em `roblox-vfx-mcp` também inicia o servidor para diagnóstico, mas não registra o cliente de IA.

O servidor aceita VFX_WS_PORT, mas a ponte original usa porta fixa 8765. Para alterar, ajuste também a ponte e recompile.

## Limitações mantidas
- Undo parcial; edições manuais não entram no histórico; Redo ausente.
- Inspector não expõe todas as propriedades, não há editor visual completo de curvas, texturas personalizadas ou persistência de projetos.
- Simulação aproximada: textura procedural fixa, orientação sempre voltada à câmera, transparência diferente dos exportadores, variação aleatória de velocidade/vida, LockedToPart sem movimento público do emissor.
- Exportadores Luau e RBXMX têm diferenças (textura, transparência e representação de EmitCount). XML válido não garante compatibilidade integral no Studio. Nenhum teste de importação no Roblox Studio foi realizado.
- WebSocket local ainda não tem autenticação nem validação de Origin. Use somente em ambiente local confiável. outputDir continua permitindo caminhos arbitrários e exportar o mesmo nome pode substituir um RBXMX existente, conforme a implementação original.
- O teste MCP utiliza um cliente WebSocket de teste, não o navegador. Captura real WebGL, interação visual e conexão a um cliente de IA não foram validadas.
- Pacotes legados/transitivos emitiram avisos de descontinuação. Não houve atualização de versão principal nem auditoria completa de segurança.
- install.sh foi recuperado e preservado; execução Linux/macOS não testada.

## Validações concluídas
- `npm.cmd install --no-audit --no-fund`: concluído nos dois projetos; lockfiles gerados.
- MCP: `npm.cmd run build` concluído sem erros.
- Angular: `npm.cmd run build` de produção concluído; 723,90 kB brutos / 167,12 kB estimados para transferência. Avisos: Node 25 fora da linha LTS e NG8107 por encadeamento opcional redundante no template, sem impedir build.
- `node smoke-check.mjs` no diretório MCP: sete ferramentas listadas pelo protocolo stdio; erro esperado sem simulador; entrega de SET_LAYERS por WebSocket; leitura e atualização de estado; exportação RBXMX. Executado em porta de teste 29843; porta 18765 estava ocupada.
- RBXMX gerado foi analisado pelo parser XML e contém um ParticleEmitter.
- Uma tentativa de build Angular antes de terminar a instalação falhou por dependências ainda incompletas; o build após a instalação terminou com sucesso.
- Não foram realizados teste visual no navegador, benchmark GPU, importação no Studio ou auditoria de segurança.
