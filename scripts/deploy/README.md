# deploy_venv.sh

按 `backend/requirements.lock.txt` 重建后端 venv，零停机切换，可回滚。

## 用法

```bash
bash scripts/deploy/deploy_venv.sh precheck          # 只读检查
ALLOW_SDIST=1 bash scripts/deploy/deploy_venv.sh prepare   # 备份 + 建 venv.new
bash scripts/deploy/deploy_venv.sh smoke             # 导入冒烟
bash scripts/deploy/deploy_venv.sh switch --yes      # 目录切换（自动修 shebang）
bash scripts/deploy/deploy_venv.sh rollback --yes    # 回滚
```

## 可覆盖变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `APP_ROOT` | `/www/wwwroot/cenkormes` | 项目目录 |
| `VENV` | `/www/server/pyporject_evn/cenkormes` | 生产 venv（宝塔路径） |
| `PY_BIN` | 从 `pyvenv.cfg` 继承 | Python 解释器 |
| `BACKUP_DIR` | `/root/cenkor_backup` | 备份目录 |
| `ALLOW_SDIST` | `0` | `1` 允许源码包编译（本项目必需） |

## 注意

- 切换只改目录名，**不重启服务**；之后手动重启 celery，web 交给宝塔守护拉起。
- venv 重命名会让 `bin/` 下入口脚本的 shebang 失效，`switch` 阶段已自动修复。
- 回滚不涉及数据库：该流程不改 schema。

详细原理与踩坑记录见知识库 `06-部署与运维/06-依赖升级与venv重建`。
