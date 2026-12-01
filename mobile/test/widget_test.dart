import 'package:flutter_test/flutter_test.dart';

import 'package:services_manager_mobile/api_client.dart';
import 'package:services_manager_mobile/main.dart';

void main() {
  testWidgets('Signed-out app shows the sign-in screen', (WidgetTester tester) async {
    apiClient.ready.value = true;
    await tester.pumpWidget(const ServicesManagerApp());
    await tester.pump();

    expect(find.text('Technician sign-in'), findsOneWidget);
    expect(find.text('Sign in'), findsOneWidget);
  });
}
