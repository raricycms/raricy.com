import RaricyLoader from './components/RaricyLoader';

// 全局路由切换加载兜底：复用原彩零位移 Logo 加载动画（带 200ms 防闪延迟）。
export default function Loading() {
  return <RaricyLoader size={68} variant="page" />;
}
