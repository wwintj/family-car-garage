# 部署基线

## 运行环境

- 操作系统：Ubuntu 24.04
- Web 入口：Nginx
- 进程管理：PM2
- 数据库：MySQL 8
- 应用监听：`127.0.0.1:4000`
- 对外域名：`car.zhec.org`
- Nginx 未来负责反向代理到本地应用端口。

## 目录规划

| 用途       | 路径                                 |
| ---------- | ------------------------------------ |
| 应用代码   | `/opt/family-car-garage`             |
| 持久化数据 | `/var/lib/family-car-garage`         |
| 私有附件   | `/var/lib/family-car-garage/private` |
| 临时文件   | `/var/lib/family-car-garage/temp`    |
| 日志       | `/var/lib/family-car-garage/logs`    |
| 备份       | `/var/lib/family-car-garage/backups` |

这些目录不会由当前本地工程自动创建。私有附件不得放在应用的 `public/` 目录，也不得通过 Nginx 静态目录直接暴露。

## 数据库

- 生产数据库名：`family_car_garage`
- 生产数据库用户：`family_car_garage_app`
- 数据库和用户已经通过 aaPanel 手动创建。
- 文档和仓库不得记录真实数据库密码。
- 数据表未来由 Prisma migration 创建；当前阶段不创建业务模型或 migration。
- Prisma 7 正式连接 MySQL 时需要配置对应的数据库驱动适配器；当前阶段仅建立 schema 和 CLI 基线，不实例化 Prisma Client。

## 进程

`ecosystem.config.cjs` 固定使用以下参数：

- 应用名：`family-car-garage`
- 模式：fork
- 实例：1
- 最大内存重启阈值：`768M`
- 监听地址与端口：`127.0.0.1:4000`

## 隔离边界

部署和维护 Family Car Garage 时，不得修改或访问服务器上已有的 `b2c-store` 和 `b2c-coldshrink` 项目。
