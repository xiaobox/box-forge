import { Component } from "react";
import type { ReactNode } from "react";
import { reportError } from "../../lib/logger";

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: { componentStack?: string }): void {
    void reportError(error, {
      type: "react-error-boundary",
      // 后端 schema 单 context value 上限 500 字符（box-forge-api/app/schemas/logs.py
      // _cap_context_value_length），保持对齐避免 422 静默丢弃
      component_stack: info.componentStack?.slice(0, 500) ?? "",
    });
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        this.props.fallback ?? (
          <div style={{ padding: 32, fontFamily: "system-ui" }}>
            <h1>出错了</h1>
            <p>页面遇到一个意外错误，已上报。请刷新重试。</p>
          </div>
        )
      );
    }
    return this.props.children;
  }
}
