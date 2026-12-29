import { gameServer } from './http.mjs'
const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 3055)
if (process.env.NODE_ENV !== 'test') process.env.DATA_DIR ||= '.data'
gameServer().listen(port, host, () => console.log('Afterroom http://' + host + ':' + port))
