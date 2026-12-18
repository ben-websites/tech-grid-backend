import { v2 as cloudinary } from 'cloudinary'
import { env } from './config/env.js'
import { initFirebaseAdmin } from './config/firebaseAdmin.js'
import { initStore } from './db/store.js'
import { createApp } from './app.js'

cloudinary.config({
  cloud_name: env.cloudinaryCloudName,
  api_key: env.cloudinaryApiKey,
  api_secret: env.cloudinaryApiSecret,
})

await initFirebaseAdmin()
await initStore()

const app = createApp()

app.listen(env.port, () => {
  console.log(`[TechGrid Express API] Running at http://localhost:${env.port} (${env.nodeEnv})`)
})
