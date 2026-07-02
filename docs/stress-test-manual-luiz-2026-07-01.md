# Stress test manual - Luiz Davi

Data: 01/07/2026  
Responsavel: Luiz Davi  
Requisito: T4 - Resiliencia sob stress  
Projeto: RideFleet / projeto-sd

## Objetivo

Validar manualmente que o servico continua respondendo sob carga concorrente, sem perder ou duplicar corridas no ingresso, e que a degradacao acontece de forma controlada.

Este teste cobre a pendencia do checklist:

```txt
Stress test manual e documentar resultado (Luiz)
```

## O que o teste faz

O script `scripts/manual-stress-test.mjs` executa um teste de carga manual:

- consulta `/health` antes do teste;
- opcionalmente deixa os motoristas da instancia originadora como `OFFLINE`;
- cria um passageiro exclusivo para o teste;
- dispara `100` solicitacoes de corrida em paralelo;
- mede sucesso, falha, IDs distintos, latencia media, p95, maximo e requests por segundo;
- observa o sistema por alguns segundos depois do disparo;
- consulta `/health`, `/metrics`, `/api/rides/stats` e `/api/rides`;
- gera um JSON em `artifacts/manual-stress-<data>.json`.

## Criterio de aprovacao

O teste e considerado aprovado se:

- a API continua viva no `/health` depois da carga;
- `success = totalRides`;
- `failed = 0`;
- `uniqueRideIds = totalRides`;
- as corridas do passageiro do teste continuam existindo no banco;
- os contadores de dominio ou Prometheus sobem de forma coerente.

Em linguagem simples: todas as requisicoes foram aceitas, cada requisicao virou exatamente uma corrida, e o servico nao caiu.

## Ambiente recomendado

Para testar delegacao/overflow com Core em outra maquina:

1. Deixar o Core ligado na outra maquina.
2. Subir duas instancias do nosso projeto nesta maquina.
3. Rodar o stress na `api-a`, que fica em `http://localhost:3200`.

## Comandos passo a passo

### 1. Entrar no projeto

```powershell
cd C:\Users\3855-2278\Documents\Codex\2026-05-21\use-o-github-para-depurar-meu\projeto-sd
```

### 2. Instalar dependencias

```powershell
pnpm install
```

### 3. Validar o Core remoto

Neste teste, o Core estava em outra maquina:

```powershell
curl http://192.168.18.214:8080/api/v1/health
```

O esperado e uma resposta parecida com:

```json
{ "status": "ok", "version": "0.4.0" }
```

### 4. Descobrir o IP desta maquina

O Core precisa conseguir chamar nossa API de volta. Por isso, configure o IP desta maquina na rede local.

No Windows:

```powershell
ipconfig
```

Use o IPv4 da rede. No teste anterior desta maquina, o IP foi:

```txt
192.168.18.29
```

### 5. Subir duas instancias do nosso projeto apontando para o Core remoto

```powershell
$env:PRESENTATION_HOST_IP="192.168.18.29"
$env:CORE_BASE_URL="http://192.168.18.214:8080"
docker compose -f infra/compose/docker-compose.remote-core-stress.yml up -d --build
```

Validar as APIs:

```powershell
curl http://localhost:3200/health
curl http://localhost:3100/health
```

### 6. Criar motorista na instancia parceira

A `api-a` sera usada como originadora sem motorista. A `api-b` precisa ter pelo menos um motorista para aceitar corridas delegadas pelo Core:

```powershell
curl -X POST http://localhost:3100/api/drivers -H "Content-Type: application/json" -d "{\"name\":\"Motorista Stress B\",\"vehiclePlate\":\"STB-1000\"}"
```

### 7. Rodar o stress test manual

```powershell
node scripts\manual-stress-test.mjs --api http://localhost:3200 --core http://192.168.18.214:8080 --rides 100 --concurrency 100 --observe-seconds 45 --force-no-drivers
```

## Niveis de carga para a apresentacao

Use `--rides` para definir o total de corridas criadas e `--concurrency` para definir quantas requisicoes ficam simultaneas.

| Cenario            | Comando                                                                                                                                                                       | Quando usar                                                         |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 100 corridas       | `node scripts\manual-stress-test.mjs --api http://localhost:3200 --core http://192.168.18.214:8080 --rides 100 --concurrency 100 --observe-seconds 45 --force-no-drivers`     | Demo principal, rapido e seguro                                     |
| 1.000 corridas     | `node scripts\manual-stress-test.mjs --api http://localhost:3200 --core http://192.168.18.214:8080 --rides 1000 --concurrency 100 --observe-seconds 45 --force-no-drivers`    | Stress medio, ainda razoavel para aula                              |
| 10.000 corridas    | `node scripts\manual-stress-test.mjs --api http://localhost:3200 --core http://192.168.18.214:8080 --rides 10000 --concurrency 200 --observe-seconds 45 --force-no-drivers`   | Stress pesado; pode demorar e encher o banco                        |
| 1.000.000 corridas | `node scripts\manual-stress-test.mjs --api http://localhost:3200 --core http://192.168.18.214:8080 --rides 1000000 --concurrency 200 --observe-seconds 45 --force-no-drivers` | Teste extremo; nao recomendado ao vivo sem tempo e maquina dedicada |

Observacao: 1.000.000 de corridas nao e um teste rapido de apresentacao. Ele gera muito dado no Postgres, muito backlog na fila e pode levar horas. Para demonstracao, o ideal e mostrar 100 ou 1.000 ao vivo e explicar que o script suporta volumes maiores com concorrencia controlada.

### 8. Guardar o resultado

O script imprime um resumo no terminal e salva o resultado completo em:

```txt
artifacts/manual-stress-<data>.json
```

Esse arquivo pode ser anexado ou usado como evidencia.

### 9. Derrubar somente o ambiente auxiliar

Depois do teste:

```powershell
docker compose -f infra/compose/docker-compose.remote-core-stress.yml down
```

## Resultado observado

```txt
Total de corridas disparadas: 100
Sucesso: 100
Falhas: 0
IDs distintos: 100
Duracao do disparo: 1175 ms
Requests por segundo: 85.11 req/s
Latencia media: 1000.22 ms
Latencia p95: 1152 ms
Latencia maxima: 1157 ms
Health depois: DEGRADED
Delta stats.local: 0
Delta stats.delegatedOut: 100
Delta metric delegated_out: 100
Delta metric Core accepted: 100
Arquivo JSON gerado: artifacts/manual-stress-20260701-214231.json
```

Resultado: aprovado.

O servico aceitou as 100 solicitacoes concorrentes, criou 100 corridas distintas, nao retornou falhas HTTP no ingresso e continuou respondendo depois da carga. Como a `api-a` estava sem motoristas, o estado `DEGRADED` no health e esperado: o sistema degradou para delegacao/compensacao em vez de cair.

## Como explicar para o professor

Minha parte foi validar a resiliencia sob stress.

Eu rodei um teste manual disparando 100 solicitacoes de corrida concorrentes contra a instancia originadora do nosso servico. Antes e depois da carga, consultei `/health`, `/metrics` e os contadores de corridas.

O objetivo era provar que, mesmo com varias requisicoes chegando ao mesmo tempo, o sistema nao perde corrida, nao duplica ID e continua respondendo. Quando a instancia nao tem motorista disponivel, ela degrada pelo caminho esperado: marca a corrida para delegacao em vez de travar ou derrubar a API.

O resultado esperado e:

- 100 requisicoes aceitas;
- 100 corridas distintas;
- zero falhas;
- API viva depois do teste;
- contadores atualizados.

Isso demonstra degradacao graciosa: sob carga, o servico continua consistente e observavel.

## Observacao tecnica importante

O pipeline de delegacao de saida usa fila BullMQ com processamento serial. Por isso, o stress test foca no ingresso concorrente das corridas e na consistencia da marcacao inicial. O drain completo ate o Core pode continuar acontecendo depois, de forma controlada, pela fila.

Isso nao e falha do teste: e exatamente o comportamento esperado de uma fila que protege o sistema contra sobrecarga.
