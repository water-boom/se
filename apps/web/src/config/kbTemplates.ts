import type { WorkspaceTemplateDto } from '@syncnote/shared';

export interface KbTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  defaultTitle: string;
  icon: string;
  sections: string[];
  initialAst?: Record<string, any>;
  contentMd: string;
}

function heading(level: number, text: string) {
  return {
    type: 'heading',
    attrs: { level },
    content: [{ type: 'text', text }],
  };
}

function paragraph(text: string) {
  return {
    type: 'paragraph',
    content: text ? [{ type: 'text', text }] : [],
  };
}

function bulletList(items: string[]) {
  return {
    type: 'bulletList',
    content: items.map((item) => ({
      type: 'listItem',
      content: [paragraph(item)],
    })),
  };
}

function taskList(items: string[]) {
  return {
    type: 'taskList',
    content: items.map((item) => ({
      type: 'taskItem',
      attrs: { checked: false },
      content: [paragraph(item)],
    })),
  };
}

function blockquote(text: string) {
  return {
    type: 'blockquote',
    content: [paragraph(text)],
  };
}

function table(headers: string[], rows: string[][]) {
  return {
    type: 'table',
    content: [
      {
        type: 'tableRow',
        content: headers.map((h) => ({
          type: 'tableHeader',
          content: [paragraph(h)],
        })),
      },
      ...rows.map((row) => ({
        type: 'tableRow',
        content: row.map((cell) => ({
          type: 'tableCell',
          content: [paragraph(cell)],
        })),
      })),
    ],
  };
}

export const KB_TEMPLATES: KbTemplate[] = [
  {
    id: 'blank',
    name: '空白知识页',
    category: '基础',
    description: '从零开始组织结构化章节、图表或团队协作记录。',
    defaultTitle: '未命名知识页',
    icon: 'emblem:folio',
    sections: ['自由排版', '支持 / 命令与多维表'],
    contentMd: '',
  },
  {
    id: 'sop',
    name: '团队规范与 SOP',
    category: '制度规范',
    description: '沉淀标准化操作流程，明确前置条件、执行步骤与核查清单，适合定稿归档。',
    defaultTitle: '团队操作规范（SOP）',
    icon: 'emblem:shield',
    sections: ['适用范围', '前置条件', '标准执行步骤', '核查清单'],
    initialAst: {
      type: 'doc',
      content: [
        blockquote('规范定稿后请开启右上角「定稿锁定」，确保全员查阅与执行统一标准版本。'),
        heading(2, '一、适用范围与维护人'),
        bulletList(['适用团队 / 角色：', '文档维护人：', '生效周期：长期有效（建议每半年复核）']),
        heading(2, '二、前置准备'),
        bulletList(['所需权限与环境：', '依赖工具或前置文档：']),
        heading(2, '三、标准操作步骤'),
        bulletList(['步骤 1：', '步骤 2：', '步骤 3：']),
        heading(2, '四、上线前核查清单'),
        taskList(['已完成关键参数双人复核', '已在测试环境验证回滚路径', '已通知相关业务方与值班人员']),
      ],
    },
    contentMd: [
      '> 规范定稿后请开启右上角「定稿锁定」，确保全员查阅与执行统一标准版本。',
      '',
      '## 一、适用范围与维护人',
      '- 适用团队 / 角色：',
      '- 文档维护人：',
      '- 生效周期：长期有效（建议每半年复核）',
      '',
      '## 二、前置准备',
      '- 所需权限与环境：',
      '- 依赖工具或前置文档：',
      '',
      '## 三、标准操作步骤',
      '- 步骤 1：',
      '- 步骤 2：',
      '- 步骤 3：',
      '',
      '## 四、上线前核查清单',
      '- [ ] 已完成关键参数双人复核',
      '- [ ] 已在测试环境验证回滚路径',
      '- [ ] 已通知相关业务方与值班人员',
    ].join('\n'),
  },
  {
    id: 'tech-spec',
    name: '技术方案设计（RFC）',
    category: '工程研发',
    description: '统一评审背景目标、模块架构、接口数据契约与发布风险预案。',
    defaultTitle: '技术架构设计方案',
    icon: 'emblem:layers',
    sections: ['背景目标', '方案架构', '接口契约表', '风险与回滚'],
    initialAst: {
      type: 'doc',
      content: [
        heading(2, '一、背景与建设目标'),
        paragraph('简述当前痛点、业务诉求与核心量化指标。'),
        heading(2, '二、总体方案设计'),
        bulletList(['核心模块边界与职责：', '关键状态机 / 数据流说明：', '性能与安全隔离考量：']),
        heading(2, '三、接口与数据契约'),
        table(
          ['模块 / 接口', '说明', '责任人'],
          [
            ['POST /api/v1/...', '核心业务变更入口', '待认领'],
            ['Schema / 迁移', '新增字段或索引说明', '待认领'],
          ],
        ),
        heading(2, '四、风险评估与上线 Checklist'),
        taskList(['兼容存量数据迁移脚本', '补充单元测试与集成冒烟用例', '灰度开关与故障回滚预案']),
      ],
    },
    contentMd: [
      '## 一、背景与建设目标',
      '简述当前痛点、业务诉求与核心量化指标。',
      '',
      '## 二、总体方案设计',
      '- 核心模块边界与职责：',
      '- 关键状态机 / 数据流说明：',
      '- 性能与安全隔离考量：',
      '',
      '## 三、接口与数据契约',
      '| 模块 / 接口 | 说明 | 责任人 |',
      '| --- | --- | --- |',
      '| POST /api/v1/... | 核心业务变更入口 | 待认领 |',
      '| Schema / 迁移 | 新增字段或索引说明 | 待认领 |',
      '',
      '## 四、风险评估与上线 Checklist',
      '- [ ] 兼容存量数据迁移脚本',
      '- [ ] 补充单元测试与集成冒烟用例',
      '- [ ] 灰度开关与故障回滚预案',
    ].join('\n'),
  },
  {
    id: 'prd',
    name: '需求规格说明书（PRD）',
    category: '产品规划',
    description: '清晰定义用户场景、业务规则表与可验收交付边界。',
    defaultTitle: '功能需求规格说明（PRD）',
    icon: 'emblem:compass',
    sections: ['需求背景', '目标角色', '功能矩阵表', '验收标准'],
    initialAst: {
      type: 'doc',
      content: [
        heading(2, '一、需求背景与价值'),
        paragraph('描述触发本次需求的用户问题及预期解决效果。'),
        heading(2, '二、功能范围与优先级'),
        table(
          ['编号', '功能点', '优先级', '备注'],
          [
            ['FR-01', '核心主流程', 'P0', '必填'],
            ['FR-02', '异常与权限边界', 'P1', '兼容只读与外链访客'],
          ],
        ),
        heading(2, '三、关键约束与不纳入范围'),
        bulletList(['权限要求：', '明确不纳入本迭代的能力：']),
        heading(2, '四、验收标准'),
        taskList(['主流程交互与持久化闭环通过', '异常分支提示清晰且无静默失败', '完成跨端桌面与移动端走查']),
      ],
    },
    contentMd: [
      '## 一、需求背景与价值',
      '描述触发本次需求的用户问题及预期解决效果。',
      '',
      '## 二、功能范围与优先级',
      '| 编号 | 功能点 | 优先级 | 备注 |',
      '| --- | --- | --- | --- |',
      '| FR-01 | 核心主流程 | P0 | 必填 |',
      '| FR-02 | 异常与权限边界 | P1 | 兼容只读与外链访客 |',
      '',
      '## 三、关键约束与不纳入范围',
      '- 权限要求：',
      '- 明确不纳入本迭代的能力：',
      '',
      '## 四、验收标准',
      '- [ ] 主流程交互与持久化闭环通过',
      '- [ ] 异常分支提示清晰且无静默失败',
      '- [ ] 完成跨端桌面与移动端走查',
    ].join('\n'),
  },
  {
    id: 'postmortem',
    name: '事故复盘报告',
    category: '运维复盘',
    description: '记录事故时间线、根本原因分析与可追踪整改动作，避免同类问题重复发生。',
    defaultTitle: '线上故障复盘报告',
    icon: 'emblem:matrix',
    sections: ['影响概览', '时间线', '根因分析', '改进清单'],
    initialAst: {
      type: 'doc',
      content: [
        blockquote('复盘原则：对事不对人，重点关注监控盲区、防御机制与制度改进。'),
        heading(2, '一、事故摘要'),
        table(
          ['维度', '详情'],
          [
            ['发生时间与持续时长', 'YYYY-MM-DD HH:mm（共 __ 分钟）'],
            ['影响范围与级别', 'P1 / 受影响模块：'],
            ['恢复方式', '回滚 / 限流 / 配置切换'],
          ],
        ),
        heading(2, '二、处理时间线'),
        bulletList(['T+0：告警触发 / 用户反馈', 'T+10m：定位根因与止血', 'T+30m：服务全面恢复与验证']),
        heading(2, '三、根因分析（5-Why）'),
        paragraph('梳理直接触发原因、深层架构隐患及监控未提前捕获的原因。'),
        heading(2, '四、整改措施（Action Items）'),
        taskList(['修复缺陷并补充回归测试（负责人 / 截止日）', '补充关键指标告警规则与预案演练']),
      ],
    },
    contentMd: [
      '> 复盘原则：对事不对人，重点关注监控盲区、防御机制与制度改进。',
      '',
      '## 一、事故摘要',
      '| 维度 | 详情 |',
      '| --- | --- |',
      '| 发生时间与持续时长 | YYYY-MM-DD HH:mm（共 __ 分钟） |',
      '| 影响范围与级别 | P1 / 受影响模块： |',
      '| 恢复方式 | 回滚 / 限流 / 配置切换 |',
      '',
      '## 二、处理时间线',
      '- T+0：告警触发 / 用户反馈',
      '- T+10m：定位根因与止血',
      '- T+30m：服务全面恢复与验证',
      '',
      '## 三、根因分析（5-Why）',
      '梳理直接触发原因、深层架构隐患及监控未提前捕获的原因。',
      '',
      '## 四、整改措施（Action Items）',
      '- [ ] 修复缺陷并补充回归测试（负责人 / 截止日）',
      '- [ ] 补充关键指标告警规则与预案演练',
    ].join('\n'),
  },
  {
    id: 'meeting',
    name: '团队会议纪要',
    category: '协作同步',
    description: '快速同步议程讨论要点、最终拍板决议与责任人待办事项。',
    defaultTitle: '团队周会与决策纪要',
    icon: 'emblem:orbit',
    sections: ['会议信息', '关键决议', '行动待办'],
    initialAst: {
      type: 'doc',
      content: [
        heading(2, '一、基本信息'),
        bulletList(['会议时间：', '参会成员：', '主持人 / 记录人：']),
        heading(2, '二、核心议题与结论'),
        bulletList(['议题 1：进展同步与阻塞排查', '议题 2：关键方案拍板与口径确认']),
        heading(2, '三、后续行动待办'),
        taskList(['[负责人] 完成里程碑事项并更新知识库章节', '[负责人] 跟进未闭环风险项至下次同步']),
      ],
    },
    contentMd: [
      '## 一、基本信息',
      '- 会议时间：',
      '- 参会成员：',
      '- 主持人 / 记录人：',
      '',
      '## 二、核心议题与结论',
      '- 议题 1：进展同步与阻塞排查',
      '- 议题 2：关键方案拍板与口径确认',
      '',
      '## 三、后续行动待办',
      '- [ ] [负责人] 完成里程碑事项并更新知识库章节',
      '- [ ] [负责人] 跟进未闭环风险项至下次同步',
    ].join('\n'),
  },
];

export function workspaceTemplateToKbTemplate(tpl: WorkspaceTemplateDto): KbTemplate {
  return {
    id: tpl.id,
    name: tpl.title,
    category: tpl.category || '团队模板',
    description: tpl.description || '团队沉淀的自定义知识模板',
    defaultTitle: tpl.title,
    icon: tpl.icon || 'emblem:folio',
    sections: tpl.creatorName ? [`创建者：${tpl.creatorName}`] : ['团队自定义'],
    initialAst: tpl.contentAst,
    contentMd: '',
  };
}
