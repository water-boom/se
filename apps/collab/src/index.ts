import { Server } from '@hocuspocus/server';
import { DocPermission } from '@syncnote/shared';
import dotenv from 'dotenv';

dotenv.config();

const port = Number(process.env.COLLAB_PORT) || 1234;

export const server = Server.configure({
  port,
  async onAuthenticate(_data) {
    return {
      user: { id: 'anonymous', permission: DocPermission.READ },
    };
  },
});

if (process.env.NODE_ENV !== 'test') {
  server.listen().then(() => {
    console.log(`SyncNote Collab Server listening on port ${port}`);
  });
}
