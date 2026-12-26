import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { PrismaService } from './prisma/prisma.service';
import { StarterService } from './modules/starter/starter.service';

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email || process.argv.length !== 3)
    throw new Error('请传入一个已注册账号的邮箱');
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const user = await app.get(PrismaService).user.findUniqueOrThrow({
      where: { email },
      select: { id: true },
    });
    const created = await app.get(StarterService).install(user.id);
    console.log(
      created
        ? '已导入三个示例空间，共 30 篇文档。'
        : '已有示例或同名自有空间，整组跳过。',
    );
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
