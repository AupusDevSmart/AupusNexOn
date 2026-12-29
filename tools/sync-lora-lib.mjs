// Gera public/iot-firmware-lora.js a partir da fonte canonica firmware-libs/lora_nexon/
// (Protocolo LoRa NexON binario rev 16: lib + sessao + glue lnx). Os geradores usam
// LoraNexonGen.files() so' nas TONs com "Protocolo LoRa = binario".
//   node tools/sync-lora-lib.mjs          -> regenera
//   node tools/sync-lora-lib.mjs --check  -> exit 1 se o JS nao bate com a fonte
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const LIB = join(ROOT, 'firmware-libs', 'lora_nexon');
const OUT = join(ROOT, 'public', 'iot-firmware-lora.js');

const FILES = [
  ['include/lora_nexon.h', join(LIB, 'lora_nexon.h')],
  ['src/lora_nexon.cpp', join(LIB, 'lora_nexon.cpp')],
  ['include/lora_sessao.h', join(LIB, 'lora_sessao.h')],
  ['src/lora_sessao.cpp', join(LIB, 'lora_sessao.cpp')],
  ['include/lnx.h', join(LIB, 'glue', 'lnx.h')],
  ['src/lnx.cpp', join(LIB, 'glue', 'lnx.cpp')],
];

const corpo = FILES.map(([dst, src]) => `    ${JSON.stringify(dst)}: ${JSON.stringify(readFileSync(src, 'utf8'))},`).join('\n');
const js = `// GERADO por tools/sync-lora-lib.mjs a partir de firmware-libs/lora_nexon/ — NAO editar aqui.
// Protocolo LoRa NexON binario (rev 16): lib lora_nexon + lora_sessao + glue lnx.
// Carregado ANTES dos geradores (iot-diagram.tsx e tools/fw-regress).
var LoraNexonGen = (function () {
  var FILES = {
${corpo}
  };
  return {
    files: function () { var o = {}; for (var k in FILES) o[k] = FILES[k]; return o; },
  };
})();
`;

if (process.argv.includes('--check')) {
  const atual = existsSync(OUT) ? readFileSync(OUT, 'utf8') : '';
  if (atual !== js) { console.error('iot-firmware-lora.js desatualizado: rode node tools/sync-lora-lib.mjs'); process.exit(1); }
  console.log('iot-firmware-lora.js ok (identico a firmware-libs/lora_nexon)');
} else {
  writeFileSync(OUT, js);
  console.log(`gerado ${OUT} (${js.length} bytes)`);
}
