import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import lighthouse from 'lighthouse'
import { launch as launchChrome } from 'chrome-launcher'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const chromePath =
  process.env.CHROME_PATH ??
  path.join(
    process.env.LOCALAPPDATA ?? '',
    'ms-playwright',
    'chromium-1255',
    'chrome-win64',
    'chrome.exe'
  )
const outputDirectory = path.join(root, 'artifacts', 'lighthouse')
await fs.mkdir(outputDirectory, { recursive: true })

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}
const results = []
for (const formFactor of ['desktop', 'mobile']) {
  for (let run = 1; run <= 3; run++) {
    const chrome = await launchChrome({
      chromePath,
      chromeFlags: ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--no-first-run'],
    })
    try {
      const audit = await lighthouse('http://127.0.0.1:4179/', {
        port: chrome.port,
        logLevel: 'error',
        output: 'json',
        onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
        formFactor,
        screenEmulation:
          formFactor === 'mobile'
            ? { mobile: true, width: 390, height: 844, deviceScaleFactor: 1, disabled: false }
            : { mobile: false, width: 1440, height: 1080, deviceScaleFactor: 1, disabled: true },
      })
      const scores = Object.fromEntries(
        Object.entries(audit.lhr.categories).map(([name, category]) => [
          name,
          Math.round((category.score ?? 0) * 100),
        ])
      )
      results.push({
        formFactor,
        run,
        scores,
        lcpMs: audit.lhr.audits['largest-contentful-paint'].numericValue,
        tbtMs: audit.lhr.audits['total-blocking-time'].numericValue,
        cls: audit.lhr.audits['cumulative-layout-shift'].numericValue,
      })
      console.log(`${formFactor} run ${run}: ${JSON.stringify(scores)}`)
    } finally {
      await chrome.kill()
    }
  }
}

const summary = Object.fromEntries(
  ['desktop', 'mobile'].map((formFactor) => {
    const rows = results.filter((row) => row.formFactor === formFactor)
    const categories = Object.keys(rows[0].scores)
    return [
      formFactor,
      Object.fromEntries(
        categories.map((category) => [category, median(rows.map((row) => row.scores[category]))])
      ),
    ]
  })
)
const report = { url: 'http://127.0.0.1:4179/', runsPerFormFactor: 3, summary, results }
await fs.writeFile(path.join(outputDirectory, 'results.json'), JSON.stringify(report, null, 2))
console.log(`Median scores: ${JSON.stringify(summary)}`)
process.exit(0)
