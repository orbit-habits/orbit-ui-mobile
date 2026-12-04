import { Image, ScrollView } from 'react-native'

export default function Pic() {
  return (
    <ScrollView>
      <Image source={{ uri: 'https://reactnative.dev/img/tiny_logo.png' }} style={{ width: 200, height: 200 }} onLoad={() => {}} />
    </ScrollView>
  )
}
