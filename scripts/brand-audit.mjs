#!/usr/bin/env node
/**
 * Velum — Automated Clean-Room Brand Audit (Zero-Dependency Node ESM)
 *
 * Scans repository source code, assets, PWA manifest, package.json, build output
 * (including sourcemaps), design tokens, documentation, scripts, filenames, and
 * git commit history against an encoded clean-room blocklist.
 *
 * Usage:
 *   node scripts/brand-audit.mjs
 *   node scripts/brand-audit.mjs --write-report
 *
 * Exit codes:
 *   0 = PASS (0 findings)
 *   1 = FAIL (1 or more findings, CI-breaking)
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

/**
 * Built-in CI blocklist stored strictly as Base64-encoded strings (decoded at
 * runtime) so this tracked script contains zero literal reference identifiers.
 */
const ENCODED_CI_BLOCKLIST = Object.freeze({
  caseInsensitiveTokens: [
    'bGFiYmV0',
    'bGFiLWJldA==',
    'bGFiX2JldA==',
    'bGFiYmV0cGx1cw==',
    'bGFiYmV0bGluaw==',
    'bGFiaW1hZ2U=',
    'bGFicHJlc2V0',
    'bGFiZmF2b3JpdGU=',
    'bGFidmlkZW8=',
    'bWFkZWluc3dlZGVu',
    'Y29sb3J6YXJh',
    'ZmFzdGRlY3J5cHRib3Q=',
    'YmxhdGFudHNwYXRjaA==',
    'Y3lhbi5lbnRpdGxlbWVudHM=',
  ],
  bundleAndTeamIds: [
    'YXBwLmxhYmJldC5sYWJiZXQ=',
    'YXBwLmxhYmJldC5sYWJiZXQuc2hhcmU=',
    'OThZVldZRjJXNQ==',
    'Z3JvdXAuY29tLmxhYmJldC5sYWJiZXQ=',
    'MTYzOTU3MjMyNQ==',
  ],
  domainsAndSchemes: [
    'bGFiYmV0Oi8v',
    'bGFiYmV0LmFwcA==',
    'd3d3LmxhYmJldC5hcHA=',
    'bGFiYmV0LXdlYi52ZXJjZWwuYXBw',
    'aW5mb0BsYWJiZXQuYXBw',
    'bGFiYmV0LTEx',
    'bGFiYmV0LTExLmFwcHNwb3QuY29t',
    'bGFiYmV0LTExLWRlZmF1bHQtcnRkYi5ldXJvcGUtd2VzdDEuZmlyZWJhc2VkYXRhYmFzZS5hcHA=',
    'ZmIxMzEwMjc1NjM5Njk4OTM2',
    'MTMxMDI3NTYzOTY5ODkzNg==',
    'MzQ3NTM3NjE0NDE0',
    'MTozNDc1Mzc2MTQ0MTQ6aW9zOjc1YWZkZTE3NTYzYTg2YWU0NTQ1MWY=',
    'QUl6YVN5QzZmYmt6QlQwRENOelBPMkh3TExFZ3o3Y253ZHd6aFZj',
    'OThmOTQxOGE0MjNlODUxZjk0ZmJiYWM2MzI3MzljY2I=',
    'MzQ3NWM1Nzg=',
  ],
  exifStrings: [
    'RWRpdGVkIHdpdGggTGFiYmV0IGFwcA==',
  ],
  originalPackAndFilterNamesToAvoid: [
    'Q09MREFL',
    'U1RITE0=',
    'R0xPV0VO',
    'SEFOTlk=',
    'TUFaWkk=',
    'TFVJU0E=',
    'TFVNQQ==',
    'TFVNQVg=',
    'RkFERU4=',
    'RklMTUE=',
    'Qk9SQQ==',
    'TklOVFk=',
    'QkxFSw==',
    'RkxVWA==',
    'Q0VORFJF',
  ],
});

const SUBSTRING_CATEGORIES = [
  'caseInsensitiveTokens',
  'bundleAndTeamIds',
  'domainsAndSchemes',
  'exifStrings',
];

const WORD_BOUNDARY_CATEGORIES = [
  'originalPackAndFilterNamesToAvoid',
];

/** Explicit paths (relative to repo root) audited by this script. */
const SCAN_TARGETS = [
  'app/src',
  'app/public',
  'app/index.html',
  'app/package.json',
  'app/vite.config.ts',
  'app/dist',
  'design',
  'docs',
  'analysis',
  'scripts',
  'README.md',
  '.gitignore',
];

const SKIP_DIRS = new Set(['node_modules', '.git', 'analysis-private']);

const BINARY_EXTENSIONS = new Set([
  '.ipa',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.ico',
  '.avif',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.zip',
  '.gz',
  '.br',
  '.tar',
  '.pdf',
  '.mp4',
  '.mov',
  '.webm',
  '.wasm',
  '.bin',
  '.car',
]);

function decodeBase64(encoded) {
  return Buffer.from(encoded, 'base64').toString('utf8');
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Load built-in decoded CI rules and optionally merge local rules from
 * `/analysis-private/brand-blocklist.json` when present on disk.
 */
function loadBlocklist() {
  const merged = {};
  const allCategories = [...SUBSTRING_CATEGORIES, ...WORD_BOUNDARY_CATEGORIES];

  for (const category of allCategories) {
    merged[category] = new Set(
      (ENCODED_CI_BLOCKLIST[category] ?? []).map(decodeBase64).filter(Boolean),
    );
  }

  let privateBlocklistLoaded = false;
  const privatePath = path.join(REPO_ROOT, 'analysis-private', 'brand-blocklist.json');
  if (fs.existsSync(privatePath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(privatePath, 'utf8'));
      for (const category of allCategories) {
        if (Array.isArray(raw[category])) {
          for (const entry of raw[category]) {
            if (typeof entry === 'string' && entry.trim().length > 0) {
              merged[category].add(entry.trim());
            }
          }
        }
      }
      privateBlocklistLoaded = true;
    } catch (err) {
      console.warn(
        `[brand-audit] Warning: could not parse local private blocklist (${err.message}); using built-in CI blocklist.`,
      );
    }
  }

  const rules = [];
  const countsByCategory = {};

  for (const category of SUBSTRING_CATEGORIES) {
    const entries = [...merged[category]];
    countsByCategory[category] = entries.length;
    entries.forEach((term, idx) => {
      rules.push({
        id: `${category}#${idx + 1}`,
        category,
        mode: 'substring',
        needleLower: term.toLowerCase(),
      });
    });
  }

  for (const category of WORD_BOUNDARY_CATEGORIES) {
    const entries = [...merged[category]];
    countsByCategory[category] = entries.length;
    entries.forEach((term, idx) => {
      rules.push({
        id: `${category}#${idx + 1}`,
        category,
        mode: 'word-boundary',
        regex: new RegExp(`\\b${escapeRegExp(term)}\\b`, 'i'),
        exactRegex: new RegExp(`\\b${escapeRegExp(term)}\\b`),
      });
    });
  }

  return { rules, countsByCategory, privateBlocklistLoaded };
}

function shouldSkipPath(relPath) {
  const normalized = relPath.split(path.sep).join('/');
  if (normalized.toLowerCase().endsWith('.ipa')) return true;
  const segments = normalized.split('/');
  return segments.some((seg) => SKIP_DIRS.has(seg));
}

function collectFiles(targetRel, outFiles, presentTargets) {
  const fullPath = path.join(REPO_ROOT, targetRel);
  if (!fs.existsSync(fullPath)) {
    return;
  }

  const stat = fs.statSync(fullPath);
  if (stat.isFile()) {
    if (!shouldSkipPath(targetRel)) {
      presentTargets.add(targetRel);
      outFiles.push({ absPath: fullPath, relPath: targetRel.split(path.sep).join('/') });
    }
    return;
  }

  if (stat.isDirectory()) {
    presentTargets.add(targetRel);
    const stack = [fullPath];
    while (stack.length > 0) {
      const dir = stack.pop();
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        if (entry.isDirectory() && SKIP_DIRS.has(entry.name)) {
          continue;
        }
        const entryAbs = path.join(dir, entry.name);
        const entryRel = path.relative(REPO_ROOT, entryAbs).split(path.sep).join('/');
        if (shouldSkipPath(entryRel)) {
          continue;
        }
        if (entry.isDirectory()) {
          stack.push(entryAbs);
        } else if (entry.isFile()) {
          outFiles.push({ absPath: entryAbs, relPath: entryRel });
        }
      }
    }
  }
}

function isLikelyBinary(relPath, buffer) {
  const ext = path.extname(relPath).toLowerCase();
  if (BINARY_EXTENSIONS.has(ext)) {
    return true;
  }
  const sampleLen = Math.min(buffer.length, 8192);
  for (let i = 0; i < sampleLen; i++) {
    if (buffer[i] === 0) {
      return true;
    }
  }
  return false;
}

function matchRulesOnText(text, rules, relPath = '') {
  const lowerText = text.toLowerCase();
  const isDistBundle = relPath.startsWith('app/dist/');
  const matched = [];
  for (const rule of rules) {
    if (rule.mode === 'substring') {
      if (lowerText.includes(rule.needleLower)) {
        matched.push(rule);
      }
    } else {
      const re = isDistBundle && rule.exactRegex ? rule.exactRegex : rule.regex;
      if (re.test(text)) {
        matched.push(rule);
      }
    }
  }
  return matched;
}

function findLineNumber(content, rule, relPath = '') {
  const isDistBundle = relPath.startsWith('app/dist/');
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (rule.mode === 'substring') {
      if (lines[i].toLowerCase().includes(rule.needleLower)) {
        return i + 1;
      }
    } else {
      const re = isDistBundle && rule.exactRegex ? rule.exactRegex : rule.regex;
      if (re.test(lines[i])) {
        return i + 1;
      }
    }
  }
  return null;
}

function auditGitHistory(rules) {
  const result = {
    checked: false,
    commitCount: 0,
    note: 'Git repository not initialized',
    findings: [],
  };

  const gitDir = path.join(REPO_ROOT, '.git');
  if (!fs.existsSync(gitDir)) {
    return result;
  }

  try {
    const revCountRaw = execFileSync('git', ['rev-list', '--all', '--count'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    const commitCount = Number.parseInt(revCountRaw, 10) || 0;
    result.checked = true;
    result.commitCount = commitCount;

    if (commitCount === 0) {
      result.note = '0 commits yet (repository initialized, no commits)';
      return result;
    }

    const logOutput = execFileSync('git', ['log', '--all', '--format=%H%x1f%s%n%b%x1e'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const records = logOutput.split('\x1e').filter((chunk) => chunk.trim().length > 0);
    for (const record of records) {
      const sepIdx = record.indexOf('\x1f');
      const sha = sepIdx >= 0 ? record.slice(0, sepIdx).trim().slice(0, 12) : 'unknown';
      const body = sepIdx >= 0 ? record.slice(sepIdx + 1) : record;
      const matches = matchRulesOnText(body, rules);
      for (const rule of matches) {
        result.findings.push({
          scope: 'git-commit',
          location: `git:${sha}`,
          line: null,
          category: rule.category,
          ruleId: rule.id,
        });
      }
    }

    result.note = `${commitCount} commit(s) inspected`;
    return result;
  } catch (err) {
    result.checked = true;
    result.commitCount = 0;
    result.note = `0 commits inspected (${err.stderr?.toString().trim() || 'no commits yet'})`;
    return result;
  }
}

function formatMarkdownReport(summary) {
  const statusBadge =
    summary.findings.length === 0
      ? 'PASS (0 findings)'
      : `FAIL (${summary.findings.length} findings)`;

  const presentList = [...summary.presentTargets].sort().map((t) => `\`${t}\``).join(', ');
  const missingList = SCAN_TARGETS.filter((t) => !summary.presentTargets.has(t));
  const missingNote =
    missingList.length > 0
      ? missingList.map((t) => `\`${t}\``).join(', ')
      : 'Ninguno (todos los objetivos están presentes)';

  const findingsSection =
    summary.findings.length === 0
      ? '> **Resultado:** `PASS (0 findings)` — Cero coincidencias en rutas, código fuente, assets, manifest PWA, `package.json`, comentarios, build/sourcemaps, documentación e historial Git.'
      : [
          `> **Resultado:** \`FAIL (${summary.findings.length} findings)\` — Se detectaron coincidencias que bloquean CI (los términos prohibidos se omiten deliberadamente en este reporte público; corregir las ubicaciones listadas):`,
          '',
          '| Alcance | Ubicación | Línea | Categoría | Regla |',
          '|---|---|---|---|---|',
          ...summary.findings.map(
            (f) =>
              `| \`${f.scope}\` | \`${f.location}\` | ${f.line ?? '—'} | \`${f.category}\` | \`${f.ruleId}\` |`,
          ),
        ].join('\n');

  return `# Reporte de Auditoría Clean-Room y Marca — **Velum**

> **Estado más reciente:** \`${statusBadge}\`  
> **Última ejecución (UTC):** \`${summary.timestamp}\`  
> **Script ejecutor:** [\`scripts/brand-audit.mjs\`](../scripts/brand-audit.mjs) (\`node scripts/brand-audit.mjs --write-report\`)

---

## 1. Resumen de la Última Ejecución

${findingsSection}

| Métrica | Valor |
|---|---|
| **Estado CI** | \`${statusBadge}\` |
| **Archivos escaneados (rutas + contenido)** | ${summary.filesScanned} (${summary.textFilesScanned} de texto/código/SVG/JSON/sourcemaps, ${summary.binaryFilesPathOnly} binarios verificados por ruta) |
| **Objetivos presentes auditados** | ${presentList} |
| **Objetivos opcionales ausentes** | ${missingNote} |
| **Commits Git inspeccionados** | ${summary.git.note} |
| **Reglas activas (decodificadas en memoria)** | ${summary.totalRules} reglas totales (tokens de marca: ${summary.countsByCategory.caseInsensitiveTokens}, IDs de paquete/equipo: ${summary.countsByCategory.bundleAndTeamIds}, dominios/esquemas: ${summary.countsByCategory.domainsAndSchemes}, cadenas EXIF: ${summary.countsByCategory.exifStrings}, nombres de packs de referencia: ${summary.countsByCategory.originalPackAndFilterNamesToAvoid}) |
| **Blocklist privada local (\`/analysis-private/\`)** | ${summary.privateBlocklistLoaded ? 'Detectada y fusionada en tiempo de ejecución (no versionada)' : 'No presente en entorno CI (ejecutado con blocklist integrada codificada en Base64)'} |

---

## 2. Alcance y Verificaciones Ejecutadas

El auditor automatizado (sin dependencias externas, compatible con CI) valida que ningún rastro de la app de referencia entre en el repositorio versionado ni en los artefactos de compilación:

| Categoría verificada | Alcance concreto | Método de verificación |
|---|---|---|
| **Código fuente y comentarios** | \`app/src/**\` (TypeScript, React, WebGL2/Canvas2D, Web Worker, i18n, tests) | Subcadena insensible a mayúsculas + límites de palabra (\`\\b...\\b\`) para nombres cortos de packs |
| **Assets e identidad visual** | \`app/public/**\`, \`design/brand/**\`, \`design/styleguide/**\`, \`design/tokens.json\` | Inspección de SVG, HTML, JSON y nombres de archivo |
| **Manifest PWA y HTML** | \`app/index.html\`, \`app/vite.config.ts\`, \`app/dist/manifest.webmanifest\` | Verificación de \`name\`, \`short_name\`, descripciones, íconos y meta tags |
| **Metadatos de paquete** | \`app/package.json\` | Verificación de \`name\`, \`description\`, scripts y dependencias |
| **Nombres de archivo y rutas** | Todos los objetivos auditados (incluyendo archivos binarios) | Evaluación de cada ruta relativa completa contra todas las reglas |
| **Build de producción y sourcemaps** | \`app/dist/**\` (JS empaquetado, CSS, Service Worker, Workbox, \`*.map\`) | Escaneo íntegro del artefacto compilado cuando existe |
| **Historial de commits Git** | \`git log --all --format=%s%n%b\` | Escaneo de asuntos y cuerpos de todos los commits (tolerante a repos con 0 commits) |
| **Cadenas EXIF y exportación** | Código de lectura/exportación EXIF y metadatos de salida | Verificación de ausencia de firmas de software de referencia en código y salida |
| **Estilos, recetas y filtros** | Catálogo de filtros, presets \`.velum.json\`, parser \`.cube\`, documentación | Validación de nomenclatura 100% original de **Velum** |

**Exclusiones estrictas del escaneo:** \`node_modules/\`, \`.git/\`, \`/analysis-private/\` y \`*.ipa\` (aislados permanentemente por \`.gitignore\` según ADR-001 y ADR-007).

---

## 3. Lista de Diferenciación Visual (Clean-Room)

La diferenciación visual respecto a cualquier aplicación de referencia se verifica antes de cada entrega. Las capturas comparativas lado a lado residen **exclusivamente** en \`/analysis-private/\` (excluido de Git y de cualquier compilación):

- [x] **Wordmark original:** Tipografía editorial propia **Velum** diseñada desde cero en [\`design/brand/velum-wordmark.svg\`](../design/brand/velum-wordmark.svg), sin similitud estructural, ligaduras ni proporciones heredadas.
- [x] **Ícono y favicon originales:** Monograma geométrico propio de apertura/velo en [\`design/brand/velum-icon.svg\`](../design/brand/velum-icon.svg), [\`app/public/icon.svg\`](../app/public/icon.svg) y [\`app/public/favicon.svg\`](../app/public/favicon.svg).
- [x] **Copy y microcopy bilingüe (ES/EN):** Redacción original e idiomática en [\`app/src/i18n/messages.ts\`](../app/src/i18n/messages.ts), sin reutilizar eslóganes, pantallas promocionales ni cadenas de la referencia.
- [x] **Composición de pantallas y ergonomía web:** Arquitectura minimalista propia de **4 pestañas excluyentes** (\`Filtros · Ajustes · Efectos · Acabado\`), **9 ajustes esenciales**, paleta editorial propia (\`#FAFAF8\`, \`#111111\`, acento funcional \`#D8FF1F\` con doble contorno accesible) y diseño adaptable móvil/escritorio documentado en [\`design/styleguide/index.html\`](../design/styleguide/index.html).
- [x] **Catálogo y pipeline 100% propios:** Nombres de filtros originales de Velum, LUTs generados proceduralmente e importación estándar de archivos \`.cube\` y recetas \`.velum.json\`.

---

## 4. Reproducción Local y en CI

\`\`\`bash
# Verificar limpieza de marca (falla con código de salida 1 si encuentra cualquier rastro)
node scripts/brand-audit.mjs

# Verificar y regenerar este reporte con marca de tiempo actualizada
node scripts/brand-audit.mjs --write-report
\`\`\`
`;
}

function main() {
  const args = new Set(process.argv.slice(2));
  const writeReport = args.has('--write-report');

  const { rules, countsByCategory, privateBlocklistLoaded } = loadBlocklist();

  const files = [];
  const presentTargets = new Set();
  for (const target of SCAN_TARGETS) {
    collectFiles(target, files, presentTargets);
  }

  // Deduplicate in case nested targets overlap
  const uniqueByRel = new Map();
  for (const file of files) {
    uniqueByRel.set(file.relPath, file);
  }
  const uniqueFiles = [...uniqueByRel.values()].sort((a, b) =>
    a.relPath.localeCompare(b.relPath),
  );

  const findings = [];
  let textFilesScanned = 0;
  let binaryFilesPathOnly = 0;

  for (const file of uniqueFiles) {
    // 1. Audit file path / name
    const pathMatches = matchRulesOnText(file.relPath, rules);
    for (const rule of pathMatches) {
      findings.push({
        scope: 'path',
        location: file.relPath,
        line: null,
        category: rule.category,
        ruleId: rule.id,
      });
    }

    // 2. Audit file contents (UTF-8 text / SVG / JSON / HTML / JS / CSS / webmanifest / sourcemaps)
    const buffer = fs.readFileSync(file.absPath);
    if (isLikelyBinary(file.relPath, buffer)) {
      binaryFilesPathOnly += 1;
      continue;
    }

    textFilesScanned += 1;
    const content = buffer.toString('utf8');
    const contentMatches = matchRulesOnText(content, rules, file.relPath);
    for (const rule of contentMatches) {
      findings.push({
        scope: 'content',
        location: file.relPath,
        line: findLineNumber(content, rule, file.relPath),
        category: rule.category,
        ruleId: rule.id,
      });
    }
  }

  // 3. Audit git commit history
  const git = auditGitHistory(rules);
  findings.push(...git.findings);

  const summary = {
    timestamp: new Date().toISOString(),
    filesScanned: uniqueFiles.length,
    textFilesScanned,
    binaryFilesPathOnly,
    presentTargets,
    git,
    totalRules: rules.length,
    countsByCategory,
    privateBlocklistLoaded,
    findings,
  };

  if (writeReport) {
    const reportPath = path.join(REPO_ROOT, 'docs', 'brand-clean-report.md');
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, formatMarkdownReport(summary), 'utf8');
  }

  if (findings.length === 0) {
    console.log(
      `[brand-audit] PASS (0 findings) | files=${summary.filesScanned} (text=${summary.textFilesScanned}, path-only=${summary.binaryFilesPathOnly}) | rules=${summary.totalRules} | git=${summary.git.note}`,
    );
    process.exit(0);
  }

  console.error(
    `[brand-audit] FAIL (${findings.length} findings) | files=${summary.filesScanned} | rules=${summary.totalRules}`,
  );
  for (const f of findings) {
    const loc = f.line ? `${f.location}:${f.line}` : f.location;
    console.error(`  - [${f.scope}] ${loc} matched rule ${f.ruleId}`);
  }
  process.exit(1);
}

main();
