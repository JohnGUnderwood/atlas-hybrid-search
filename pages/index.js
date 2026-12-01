import Home from '../components/home';
import { AppProvider } from '../context/AppContext';
import { ToastProvider } from '@leafygreen-ui/toast';
import styles from '../components/shared.module.css';

export default function App(){
  return (
    <AppProvider>
      <ToastProvider portalClassName={styles.toastPortal}>
        <Home/>
      </ToastProvider>
    </AppProvider>
  )
}
