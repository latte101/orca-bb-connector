import { defineCheck } from 'orca/testing'

export default defineCheck({
  unconfigured: {},
  configured: {
    settings: {
      baseUrl: 'https://bitbucket.example.com',
      defaultProject: 'CORE',
      defaultRepo: 'platform-api',
      defaultAgent: 'claude',
      pollIntervalSeconds: 0
    },
    secrets: {
      'bitbucket.httpAccessToken': 'bb-test-token'
    }
  }
})
