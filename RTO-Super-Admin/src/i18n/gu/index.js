// Gujarati dictionary: every file maps the exact English text used in the code to Gujarati.
// Loaded only when Gujarati is chosen (see ../index.js). Later files win on a duplicate key, so the
// glossary words in common.js come last and keep the core terms consistent.
import server from './server.js'
import layout from './layout.js'
import auth from './auth.js'
import shared from './shared.js'
import admin from './admin.js'
import dealer from './dealer.js'
import agent from './agent.js'
import payments from './payments.js'
import vehicleDetail from './vehicleDetail.js'
import wizard from './wizard.js'
import tasks from './tasks.js'
import access from './access.js'
import common from './common.js'

export default {
  ...server,
  ...layout,
  ...auth,
  ...shared,
  ...admin,
  ...dealer,
  ...agent,
  ...payments,
  ...vehicleDetail,
  ...wizard,
  ...tasks,
  ...access,
  ...common,
}
