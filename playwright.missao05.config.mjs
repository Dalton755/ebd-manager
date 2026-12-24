// Local only. No requests to the deployed Worker.
import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
 testDir:"./e2e-local",testMatch:"student-attempt.local.spec.mjs",timeout:60000,workers:1,
 reporter:[["list"],["html",{open:"never",outputFolder:"playwright-report-missao05"}]],
 outputDir:"test-results-missao05",
 use:{baseURL:"http://127.0.0.1:4175",serviceWorkers:"block",screenshot:"only-on-failure",trace:"retain-on-failure"},
 webServer:{command:"npm run preview -- --host 127.0.0.1 --port 4175 --strictPort",url:"http://127.0.0.1:4175",reuseExistingServer:false,timeout:30000},
 projects:[{name:"Desktop",use:{...devices["Desktop Chrome"]}},{name:"Mobile",use:{...devices["Pixel 7"]}}]
});
