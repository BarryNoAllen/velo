import { createConnection, ProposedFeatures } from 'vscode-languageserver/node';
import { startServer } from './server';

// 创建连接并启动服务器
const connection = createConnection(ProposedFeatures.all);
startServer(connection);
connection.listen();