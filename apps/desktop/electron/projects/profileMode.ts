/** Only an Electron CLI launch with Vite's dev server owns development data. */
export function isDevelopmentLaunch(defaultApp: boolean | undefined, devServerUrl: string | undefined) {
  return defaultApp === true && !!devServerUrl
}

export const developmentProfile = isDevelopmentLaunch(process.defaultApp, process.env.VITE_DEV_SERVER_URL)

export const applicationName = developmentProfile ? 'TideCode Dev' : 'TideCode'
