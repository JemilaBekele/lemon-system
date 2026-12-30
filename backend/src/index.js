const http = require('http');
const express = require('express');
const config = require('./config/config');
const loader = require('./loaders');
const logger = require('./config/logger');
const SystemInitializer = require('./middlewares/initialSetup');
const exitHandler = require('./config/exitHandler');
// Add this import
// const startInvoiceCron = require('./lib/corn'); // ✅ Adjust path
const socket = require('./socket/s'); // Import the socket module
const {
  assignMissingBarcodes,
  assignMissingBatchBarcodes,
} = require('./services/barcode.service');
// Example: handle unexpected errors

// const unExpectedErrorHandler = (server) => {
//   return function (error) {
//     logger.error(error);
//     exitHandler(server);
//   };
// };

const startServer = async () => {
  try {
    const app = express();

    // Initialize Express app with all middleware and routes
    await loader(app);

    // Initialize system (roles, \, admin user)
    await SystemInitializer.initialize();
    logger.info('System initialization completed successfully');

    // Every product, variant and batch needs a barcode
    Promise.all([assignMissingBarcodes(), assignMissingBatchBarcodes()])
      .then(
        ([items, batches]) =>
          items + batches > 0 &&
          logger.info(
            `Assigned barcodes to ${items} products/variants, ${batches} batches`,
          ),
      )
      .catch((err) =>
        logger.error(`Assigning barcodes failed: ${err.message}`),
      );

    const httpServer = http.createServer(app);
    socket.init(httpServer);
    logger.info('Socket.IO initialized successfully');

    const server = httpServer.listen(config.port, () => {
      logger.info(`Server listening on port ${config.port}`);
      logger.info(`Environment: ${config.env}`);
    });
    // startInvoiceCron(); // ✅ Start the cron after system is ready
    process.on('uncaughtException', (err) => exitHandler(server, err));
    process.on('unhandledRejection', (err) => exitHandler(server, err));
    process.on('SIGTERM', () => {
      logger.info('SIGTERM received');
      if (server) {
        server.close(() => logger.info('Server closed due to SIGTERM'));
      }
    });
  } catch (error) {
    logger.error('Failed to start server:', error);
    process.exit(1);
  }
};

startServer();
