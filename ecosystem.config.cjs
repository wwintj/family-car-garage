module.exports = {
  apps: [
    {
      name: "family-car-garage",
      script: "node_modules/next/dist/bin/next",
      args: "start --hostname 127.0.0.1 --port 4000",
      cwd: "/opt/family-car-garage",
      exec_mode: "fork",
      instances: 1,
      max_memory_restart: "768M",
      env: {
        NODE_ENV: "production",
      },
    },
  ],
};
