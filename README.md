# RIFF v9

RIFF é um site para aprender guitarra com aulas interativas e praticar tablaturas no próprio navegador. Na v7, o zoom ajusta o tamanho da tablatura e a velocidade da highway controla o deslocamento horizontal da pista. O tempo da música é controlado pela velocidade de reprodução.

## Rodar localmente

Instale o Node.js, abra um terminal na pasta do projeto e execute:

```powershell
node servir.cjs
```

Abra [http://localhost:8000](http://localhost:8000). O site é estático e os modelos 3D, as fontes e as bibliotecas já estão incluídos. O microfone requer localhost ou HTTPS. Para usar os modelos interativos, abra em um navegador com WebGL.

## Aprender

- **Primeiros passos · O início** apresenta as partes da guitarra em 3D. Depois, mostra a afinação em SVG, oferece uma prática com microfone e relaciona as cordas às linhas da tablatura.
- **Primeiros passos · Cordas** tem aulas teste.

## Praticar

- Escolha uma tab das aulas em **Configurações → Tab** ou carregue um arquivo Guitar Pro local. O seletor de faixa permite escolher entre as faixas de guitarra de seis cordas reconhecidas no arquivo. A referência sonora é sintetizada.
- O player oferece navegação por tempo, velocidade, metrônomo, repetição, microfone, afinador, volume e configurações. A ampulheta alterna entre reprodução corrida e espera pela nota.
- Arraste a tab com mouse ou toque para mover a posição de reprodução. **A-B** repete o compasso do cursor. Ajuste os limites pela barra de progresso ou pelas extremidades na tab. Para sair do loop, pressione **A-B** novamente ou puxe a tab além de um dos limites.
- A guitarra destaca a corda e a casa da nota. Arraste com o botão esquerdo para girar, com o direito para mover e use a roda para dar zoom. Em **Configurações → Câmera 3D**, o modo **Livre** mantém seu enquadramento, e **Acompanhar** usa as próximas notas da tab para enquadrar a região do braço. Cordas soltas e trechos abafados usam um plano mais aberto.
- A seta recolhe a barra e deixa um Play/Pausa compacto. A configuração da tab também permite ajustar zoom, espaçamento, cursor, compensação visual, cores, acordes e feedback.

### Microfone e afinação

Ligue o microfone no player e autorize a captação. Em **Configurações → Calibração da entrada**, ajuste ganho, sensibilidade, compensação da entrada e tolerância de execução. **Calibrar com metrônomo** mede a compensação a partir dos toques nos cliques.

O **Afinador** oferece afinação padrão, Drop D e modo livre. Em uma afinação definida, clique no círculo de uma corda para escolhê-la e mantenha a bolinha na faixa verde para confirmar. Para ouvir o retorno do instrumento, use seu aplicativo de áudio, como o Stageally.

O feedback do microfone é experimental. Ruído, captação e técnica de execução interferem na leitura. O importador apresenta a sequência escrita do Guitar Pro, com as técnicas, tempos e compassos que consegue interpretar.

## Guia de técnicas

Abra **Ferramentas → Guia de técnicas** na barra superior. Cada cartão mostra um símbolo da tablatura e explica como executar a técnica.

## Editar aulas e tablaturas

O catálogo está em `conteudo/catalogo.json`. Cada módulo disponível aponta para um `modulo.json`. Use `conteudo/modelo/modulo.json` como referência para criar outro módulo. As duas aulas existentes ficam em `conteudo/primeiros-passos/modulo.json`.

- Use IDs estáveis em minúsculas, com números e hífens. Links e progresso usam esses IDs.
- Use `titulo`, `descricao`, `texto` e `minutos` para apresentar o conteúdo. `partes` divide uma etapa em mais de uma tela, e `emBreve: true` apresenta uma prévia.
- `imagem` e `imagemAlt` adicionam mídia local. Resolva os caminhos a partir da pasta do módulo.
- Para uma etapa jogável, use `modo: "nota-por-nota"` ou `modo: "corrido"`. Exemplos de exercícios e dicas estão na aula **Cordas**.
- `tab` pode apontar para um Guitar Pro dentro do módulo. Para escrever a tab no JSON, use `bpm` e `compassos`. Cada compasso tem quatro tempos a partir de zero. Cada nota usa `[tempo, corda, casa]` ou `[tempo, corda, casa, duraçãoEmTempos]`. A corda 1 é a mais fina.
- `demonstracao` aceita, por exemplo, `{"corda":6,"casa":0}` para mostrar a Mi grave solta sem iniciar um exercício.

Recarregue a página depois de editar o JSON. Para reexportar os modelos, use os scripts `exportar-braco.py` e `exportar-guitarra.py` no Blender, junto dos arquivos originais e das texturas. As licenças das bibliotecas e fontes distribuídas estão em `assets/vendor` e `assets/fonts`.
