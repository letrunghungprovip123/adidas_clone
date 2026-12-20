module.exports = {
  apps: [
    {
      name: 'nike-commerce-backend',
      script: 'scripts/start-dev.mjs',
      cwd: __dirname,
      interpreter: 'node',
      autorestart: true,
      watch: false,
      max_restarts: 10,
      restart_delay: 3000,
      env: {
        NODE_ENV: 'production',
        NODE_OPTIONS: '--max-old-space-size=160'
      }
    }
  ]
};
