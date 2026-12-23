import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60000,
  workers: 1,
  reporter: [
    ["list"],
    ["html", { open: "never" }]
  ],
  use: {
    baseURL: "https://ebd-manager-avaliacoes-hml.nethanel-tec.workers.dev",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    video: "retain-on-failure"
  },
  projects: [
    {
      name: "Desktop",
      use: { ...devices["Desktop Chrome"] }
    },
    {
      name: "Mobile",
      use: { ...devices["Pixel 7"] }
    }
  ]
});
