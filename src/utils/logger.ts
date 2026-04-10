export const logger = {
  info: (module: string, message: string, ...args: any[]) => {
    console.log(`[${new Date().toISOString()}] [INFO] [${module}] ${message}`, ...args);
  },
  warn: (module: string, message: string, ...args: any[]) => {
    console.warn(`[${new Date().toISOString()}] [WARN] [${module}] ${message}`, ...args);
  },
  error: (module: string, message: string, ...args: any[]) => {
    console.error(`[${new Date().toISOString()}] [ERROR] [${module}] ${message}`, ...args);
  }
};
