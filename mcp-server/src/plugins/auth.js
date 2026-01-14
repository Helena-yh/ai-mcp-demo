import fp from 'fastify-plugin';

// Auth disabled for local testing.
export default fp(async (fastify) => {
  fastify.addHook('preHandler', async () => {});
});
