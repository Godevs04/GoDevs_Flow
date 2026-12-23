import { router } from 'expo-router';
import { EmptyState } from '@/ui/states';
import { Screen } from '@/ui/screen';

export default function NotFound() {
  return <Screen><EmptyState title="This page is not in the app" body="The link may be old, or the page is only available on the web." action={{ label: 'Go to Home', onPress: () => router.replace('/') }} /></Screen>;
}
