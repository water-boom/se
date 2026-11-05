import { UserRole } from '@syncnote/shared';

export default function App() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="max-w-md p-8 bg-white rounded-lg shadow-md text-center">
        <h1 className="text-2xl font-bold text-gray-800 mb-4">SyncNote</h1>
        <p className="text-gray-600">
          在线文档与团队知识库系统 (Default Role: {UserRole.OWNER})
        </p>
      </div>
    </div>
  );
}
