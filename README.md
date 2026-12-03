# RIFF v12

Projeto acadêmico experimental para aprender e praticar guitarra no navegador, voltado a iniciantes.

## Como rodar

Com o Node.js instalado, execute na pasta do projeto:

```sh
node servir.cjs
```

Abra [localhost:8000](http://localhost:8000). Os modelos 3D usam WebGL. Para usar o microfone, abra o site em localhost ou HTTPS e autorize a captação no navegador.

## O que dá para fazer

- **Aprender** — conheça as partes da guitarra, pratique a afinação e aprenda a ler e tocar as cordas soltas na tablatura.
- **Praticar** — escolha uma tab, como **Ritmo**, ou importe um arquivo Guitar Pro. Ajuste a velocidade, repita um trecho com **A–B** ou use a ampulheta para esperar pela nota.
- **Precisão** — em **Praticar → Configurações → Feedback**, veja se a nota foi tocada no tempo, adiantada, atrasada ou perdida. O reconhecimento é experimental e funciona melhor com notas individuais e som limpo.
- **Ferramentas** — conheça a guitarra em 3D e consulte o afinador, o metrônomo com treino de ritmo, o guia de técnicas e o dicionário de acordes.

A análise de áudio acontece no navegador, sem gravação nem envio do som.

## Créditos

Modelo 3D de [Oleksandr Zymohliad](https://www.cgtrader.com/designers/oleksandr-zymohliad). As licenças das bibliotecas e fontes distribuídas estão em `assets/vendor` e `assets/fonts`. Consulte as licenças e permissões dos recursos de terceiros antes de reutilizá-los.
