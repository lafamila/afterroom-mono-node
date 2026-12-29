FROM node:24-alpine
WORKDIR /app
COPY --chown=node:node package.json ./
COPY --chown=node:node server/ server/
COPY --chown=node:node public/ public/
RUN mkdir -p /app/.data && chown node:node /app/.data
USER node
ENV DATA_DIR=/app/.data HOST=0.0.0.0 PORT=3055 NODE_ENV=production
EXPOSE 3055
HEALTHCHECK --interval=30s --timeout=4s --start-period=5s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server/index.mjs"]
